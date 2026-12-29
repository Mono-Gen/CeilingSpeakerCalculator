package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	stdRuntime "runtime"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

// 数値は小数もあり得る(CSV の取り込みでは 2kHz の角度を「指向角×0.9」で補う)。
// 整数型にすると画面からの呼び出しを受け取れず、保存に失敗するので、全て float64 にする。
type FreqBounds struct {
	Min float64 `json:"min"`
	Max float64 `json:"max"`
}

type SpecBand struct {
	Start float64 `json:"start"`
	End   float64 `json:"end"`
	DI    float64 `json:"di"`
	Sens  float64 `json:"sens"`
}

type Speaker struct {
	Model        string         `json:"Model"`
	Type         string         `json:"Type"`
	FormFactor   string         `json:"FormFactor"`
	Sensitivity  float64        `json:"Sensitivity"`
	Taps         string         `json:"Taps,omitempty"`
	MaxPower     float64        `json:"MaxPower"`
	ProgramPower float64        `json:"ProgramPower"`
	FreqResponse FreqBounds     `json:"FreqResponse"`
	FreqRange    FreqBounds     `json:"FreqRange"`
	Profiles     map[string]float64 `json:"Profiles"`
	HBeam        float64        `json:"H_Beam"`
	VBeam        float64        `json:"V_Beam"`
	Specs        []SpecBand     `json:"Specs"`
	URL          string         `json:"url"`
}

type AppConfig struct {
	RecentFiles []string `json:"recentFiles"`
	SpeakersDir string   `json:"speakersDir"`
}

func (a *App) loadConfig() AppConfig {
	confPath := a.getConfigFile()
	var conf AppConfig

	conf.RecentFiles = []string{}

	if _, err := os.Stat(confPath); os.IsNotExist(err) {
		return conf
	}

	data, err := os.ReadFile(confPath)
	if err != nil {
		return conf
	}

	_ = json.Unmarshal(data, &conf)
	if conf.RecentFiles == nil {
		conf.RecentFiles = []string{}
	}
	return conf
}

func (a *App) saveConfig(conf AppConfig) error {
	confPath := a.getConfigFile()
	
	// Ensure parent directory exists before writing file
	dir := filepath.Dir(confPath)
	if err := os.MkdirAll(dir, 0755); err != nil {
		return err
	}

	data, err := json.MarshalIndent(conf, "", "  ")
	if err != nil {
		return err
	}
	return writeFileAtomic(confPath, data, 0644)
}

// App struct
type App struct {
	ctx         context.Context
	appDir      string
	speakersDir string
	configFile  string

	// Wails は画面からの呼び出しを並行して実行する。スピーカーの保存・削除・名前変更は
	// 「調べてから書く」処理なので、この鍵で1つずつ行う(同時の取り込みでファイル名を奪い合わないため)
	libraryMu sync.Mutex

	// 未保存の変更があるか。画面から SetUnsaved で伝えられ、ウィンドウを閉じるときに見る
	unsavedMu  sync.Mutex
	unsaved    bool
	unsavedSeq int64

	// ダイアログの言語。画面から SetLanguage で伝えられる
	langMu  sync.Mutex
	lang    string
	langSeq int64
}

// NewApp creates a new App application struct
func NewApp() *App {
	return &App{}
}

// startup is called when the app starts. The context is saved
// so we can call the runtime methods
func (a *App) startup(ctx context.Context) {
	a.ctx = ctx
	
	// Load configuration
	conf := a.loadConfig()
	if conf.SpeakersDir != "" {
		a.speakersDir = conf.SpeakersDir
	}

	a.initAppDirectories()
}

// SetUnsaved は、未保存の変更があるかを画面から受け取る。seq は、後の通知ほど大きい番号。
// Wails は呼び出しを並行して実行するため、順序が入れ替わって届いた古い通知は捨てる。
func (a *App) SetUnsaved(seq int64, unsaved bool) {
	a.unsavedMu.Lock()
	defer a.unsavedMu.Unlock()
	if seq > a.unsavedSeq {
		a.unsavedSeq, a.unsaved = seq, unsaved
	}
}

func (a *App) hasUnsaved() bool {
	a.unsavedMu.Lock()
	defer a.unsavedMu.Unlock()
	return a.unsaved
}

// beforeClose はウィンドウを閉じる直前に呼ばれる。true を返すと閉じるのをやめる。
func (a *App) beforeClose(ctx context.Context) bool {
	return a.shouldKeepOpen(func() (string, error) {
		texts := a.texts()
		return runtime.MessageDialog(ctx, runtime.MessageDialogOptions{
			Type:          runtime.QuestionDialog,
			Title:         texts.unsavedTitle,
			Message:       texts.unsavedMessage,
			// 訳さない。macOS では押したボタンの文字がそのまま返り、shouldKeepOpen がそれで判定する
			Buttons:       []string{"Yes", "No"},
			DefaultButton: "No",
			CancelButton:  "No",
		})
	})
}

// shouldKeepOpen は、未保存の変更があれば ask で確認し、閉じるのをやめるべきかを返す。
func (a *App) shouldKeepOpen(ask func() (string, error)) bool {
	if !a.hasUnsaved() {
		return false
	}
	answer, err := ask()
	if err != nil {
		// 確認できないまま変更を捨てない
		log.Printf("Warning: failed to ask about unsaved changes: %v", err)
		return true
	}
	return answer != "Yes"
}

// AppDirectories paths
func (a *App) getAppDir() string {
	if a.appDir != "" {
		return a.appDir
	}
	exePath, err := os.Executable()
	if err != nil {
		return "."
	}
	exeDir := filepath.Dir(exePath)

	// exe の隣に書き込めるなら従来どおり(ポータブル運用・既存ユーザーのデータをそのまま使う)。
	// Program Files 配下などに書込み不可でインストールされた場合は、ユーザー設定ディレクトリへ退避する。
	if isDirWritable(exeDir) {
		a.appDir = exeDir
		return a.appDir
	}
	cfgDir, err := os.UserConfigDir()
	if err != nil {
		log.Printf("Warning: exe dir is not writable and user config dir is unavailable: %v", err)
		a.appDir = exeDir
		return a.appDir
	}
	fallback := filepath.Join(cfgDir, "CeilingSpeakerCalculator")
	if err := os.MkdirAll(fallback, 0755); err != nil {
		log.Printf("Warning: failed to create fallback app directory %s: %v", fallback, err)
	}
	migrateLegacyData(exeDir, fallback)
	a.appDir = fallback
	return a.appDir
}

// isDirWritable は一時ファイルを作れるかで書込み可否を判定する。
func isDirWritable(dir string) bool {
	f, err := os.CreateTemp(dir, ".write-test-*")
	if err != nil {
		return false
	}
	name := f.Name()
	f.Close()
	os.Remove(name)
	return true
}

// migrateLegacyData は旧保存先(exe の隣)の config.json と Speakers/*.json を、
// 新保存先に無い場合に限って一度だけコピーする。既存ファイルは上書きしない。
func migrateLegacyData(oldDir, newDir string) {
	// 移行済みの印。無いと、新側で削除した機種が再起動のたびに旧側から復活してしまう
	marker := filepath.Join(newDir, ".migrated")
	if _, err := os.Stat(marker); err == nil {
		return
	}
	// 1つでも失敗したらマーカーを書かず、次回起動で再試行できるようにする
	ok := true
	defer func() {
		if !ok {
			return
		}
		if err := os.WriteFile(marker, []byte("1"), 0644); err != nil {
			log.Printf("Warning: failed to write migration marker: %v", err)
		}
	}()
	copyIfMissing := func(src, dst string) {
		in, err := os.Open(src)
		if err != nil {
			if !os.IsNotExist(err) {
				ok = false
				log.Printf("Warning: failed to migrate %s: %v", src, err)
			}
			return
		}
		defer in.Close()
		if err := publishIfMissing(dst, in); err != nil {
			ok = false
			log.Printf("Warning: failed to migrate %s: %v", src, err)
		}
	}
	copyIfMissing(filepath.Join(oldDir, "config.json"), filepath.Join(newDir, "config.json"))

	oldSpk := filepath.Join(oldDir, "Speakers")
	newSpk := filepath.Join(newDir, "Speakers")
	files, err := os.ReadDir(oldSpk)
	if err != nil {
		if !os.IsNotExist(err) {
			ok = false
		}
		return
	}
	if err := os.MkdirAll(newSpk, 0755); err != nil {
		ok = false
		log.Printf("Warning: failed to create %s: %v", newSpk, err)
		return
	}
	for _, f := range files {
		if f.IsDir() || !strings.HasSuffix(strings.ToLower(f.Name()), ".json") {
			continue
		}
		copyIfMissing(filepath.Join(oldSpk, f.Name()), filepath.Join(newSpk, f.Name()))
	}
}

// publishIfMissing は、dst が無い場合だけ r の内容を書き込む。
// 途中で失敗しても書きかけの dst を残さない(残すと、次回の移行で「コピー済み」と誤認して飛ばしてしまう)。
// 確認した後に、別に起動したアプリが先に dst を作っても、それを上書きしない。
func publishIfMissing(dst string, r io.Reader) error {
	_, err := publishNew(dst, r, 0644)
	return err
}

func (a *App) getSpeakersDir() string {
	if a.speakersDir != "" {
		return a.speakersDir
	}
	return filepath.Join(a.getAppDir(), "Speakers")
}

func (a *App) getConfigFile() string {
	if a.configFile != "" {
		return a.configFile
	}
	return filepath.Join(a.getAppDir(), "config.json")
}

// Initialize directories and default library if empty
func (a *App) initAppDirectories() {
	appDir := a.getAppDir()
	spkDir := a.getSpeakersDir()

	if err := os.MkdirAll(appDir, 0755); err != nil {
		log.Printf("Warning: failed to create app directory %s: %v", appDir, err)
	}
	if err := os.MkdirAll(spkDir, 0755); err != nil {
		log.Printf("Warning: failed to create speakers directory %s: %v", spkDir, err)
	}

	// Check if Speakers directory is empty
	files, err := os.ReadDir(spkDir)
	if err == nil && len(files) == 0 {
		a.writeDefaultSpeakers()
	}
}

// Write default speaker assets to JSON files in the library directory
func (a *App) writeDefaultSpeakers() {
	defaults := []Speaker{
		{
			Model:        "Ceiling SP 1",
			Type:         "full-range",
			FormFactor:   "ceiling",
			Sensitivity:  86,
			Taps:         "8,4,2,1",
			MaxPower:     15,
			ProgramPower: 30,
			FreqResponse: FreqBounds{Min: 80, Max: 16000},
			FreqRange:    FreqBounds{Min: 60, Max: 20000},
			Profiles:     map[string]float64{"broadband": 150, "f1k": 150, "f2k": 135, "f4k": 112},
			HBeam:        150,
			VBeam:        150,
			Specs:        []SpecBand{},
			URL:          "",
		},
		{
			Model:        "Ceiling Sub 1",
			Type:         "subwoofer",
			FormFactor:   "ceiling",
			Sensitivity:  89,
			Taps:         "80,40,20,10",
			MaxPower:     100,
			ProgramPower: 200,
			FreqResponse: FreqBounds{Min: 42, Max: 180},
			FreqRange:    FreqBounds{Min: 32, Max: 300},
			Profiles:     map[string]float64{"broadband": 180, "f1k": 180, "f2k": 180, "f4k": 180},
			HBeam:        180,
			VBeam:        180,
			Specs: []SpecBand{
				{Start: 32, End: 300, DI: 3, Sens: 0},
			},
			URL: "",
		},
		{
			Model:        "Surface SP 1",
			Type:         "full-range",
			FormFactor:   "box",
			Sensitivity:  90,
			Taps:         "30,15,7.5,3.7",
			MaxPower:     100,
			ProgramPower: 200,
			FreqResponse: FreqBounds{Min: 80, Max: 16000},
			FreqRange:    FreqBounds{Min: 60, Max: 20000},
			Profiles:     map[string]float64{"broadband": 100, "f1k": 100, "f2k": 90, "f4k": 80},
			HBeam:        100,
			VBeam:        80,
			Specs: []SpecBand{
				{Start: 1000, End: 16000, DI: 7.6, Sens: 0},
			},
			URL: "",
		},
	}

	for _, spk := range defaults {
		if err := a.SaveSpeaker(spk); err != nil {
			log.Printf("Warning: failed to save default speaker %s: %v", spk.Model, err)
		}
	}
}

// sanitizeFilename removes forbidden filename characters
func sanitizeFilename(name string) string {
	reg := regexp.MustCompile(`[\\/:*?"<>|]`)
	return reg.ReplaceAllString(name, "_")
}

// --- App API (Wails Bindings) ---

// GetLibrary scans Speakers directory and returns list of speaker specifications
func (a *App) GetLibrary() []Speaker {
	dir := a.getSpeakersDir()
	files, err := os.ReadDir(dir)
	if err != nil {
		log.Printf("Error reading speakers directory %s: %v", dir, err)
		return []Speaker{}
	}

	var library []Speaker
	for _, f := range files {
		if f.IsDir() || !strings.HasSuffix(strings.ToLower(f.Name()), ".json") {
			continue
		}

		path := filepath.Join(dir, f.Name())
		data, err := os.ReadFile(path)
		if err != nil {
			log.Printf("Error reading speaker file %s: %v", path, err)
			continue
		}

		var spk Speaker
		if err := json.Unmarshal(data, &spk); err != nil {
			log.Printf("Error parsing speaker JSON in %s: %v", path, err)
			continue
		}
		library = append(library, spk)
	}

	return library
}

// SaveSpeaker saves single speaker spec to JSON file
func (a *App) SaveSpeaker(spk Speaker) error {
	a.libraryMu.Lock()
	defer a.libraryMu.Unlock()
	_, err := a.saveSpeakerLocked(spk)
	return err
}

// AddMissingSpeaker は、同じ名前の機種がライブラリに無い場合だけ追加し、ライブラリにある仕様を返す。
// プロジェクトに入っている仕様で、利用者のライブラリを書き換えないために使う。
func (a *App) AddMissingSpeaker(spk Speaker) (Speaker, error) {
	a.libraryMu.Lock()
	defer a.libraryMu.Unlock()
	existing, err := findSpeakerFiles(a.getSpeakersDir(), spk.Model)
	if err != nil {
		return Speaker{}, err
	}
	if len(existing) > 0 {
		data, err := os.ReadFile(existing[0])
		if err != nil {
			return Speaker{}, err
		}
		var current Speaker
		err = json.Unmarshal(data, &current)
		return current, err
	}
	_, err = a.createSpeakerFile(spk)
	return spk, err
}

// saveSpeakerLocked は SaveSpeaker の本体。書き込んだファイルのパスを返す。libraryMu を取得してから呼ぶこと。
func (a *App) saveSpeakerLocked(spk Speaker) (string, error) {
	if strings.TrimSpace(spk.Model) == "" {
		return "", errors.New("invalid speaker model name")
	}
	// 同じ Model の既存ファイルがあれば、衝突回避で付いた _1.json 等も含めてそれを更新する
	// (再保存のたびに別ファイルが増え、削除しても復活する問題を防ぐ)
	existing, err := findSpeakerFiles(a.getSpeakersDir(), spk.Model)
	if err != nil {
		return "", err
	}
	if len(existing) > 0 {
		data, err := json.MarshalIndent(spk, "", "  ")
		if err != nil {
			return "", err
		}
		return existing[0], writeFileAtomic(existing[0], data, 0644)
	}
	return a.createSpeakerFile(spk)
}

// createSpeakerFile は、機種を必ず新しいファイルとして保存し、そのパスを返す。既にあるファイルは決して書き換えない。
// libraryMu を取得してから呼ぶこと。
func (a *App) createSpeakerFile(spk Speaker) (string, error) {
	if strings.TrimSpace(spk.Model) == "" {
		return "", errors.New("invalid speaker model name")
	}
	data, err := json.MarshalIndent(spk, "", "  ")
	if err != nil {
		return "", err
	}
	dir := a.getSpeakersDir()

	// 別機種のファイルがサニタイズ後の同名で存在する場合は、連番を付けて上書きを防ぐ。
	// 「無い時だけ作る」ので、もう1つ起動したアプリが同時に書いても、相手のファイルを上書きしない
	base := sanitizeFilename(spk.Model)
	for i := 0; i <= 100; i++ {
		name := base + ".json"
		if i > 0 {
			name = fmt.Sprintf("%s_%d.json", base, i)
		}
		path := filepath.Join(dir, name)
		created, err := publishNew(path, bytes.NewReader(data), 0644)
		if err != nil {
			return "", err
		}
		if created {
			return path, nil
		}
	}
	return "", errors.New("cannot save speaker: filename collision could not be resolved safely")
}

// RenameSpeaker は、機種 oldModel を spk の内容(新しい名前)へ変更する。
// 新しいファイルを保存できてから古いファイルを消すので、途中で失敗しても元の仕様は残る。
func (a *App) RenameSpeaker(oldModel string, spk Speaker) error {
	if strings.TrimSpace(oldModel) == "" {
		return errors.New("empty model name")
	}
	a.libraryMu.Lock()
	defer a.libraryMu.Unlock()

	if oldModel == spk.Model {
		_, err := a.saveSpeakerLocked(spk)
		return err
	}
	dir := a.getSpeakersDir()
	taken, err := findSpeakerFiles(dir, spk.Model)
	if err != nil {
		return err
	}
	if len(taken) > 0 {
		return fmt.Errorf("a speaker named %q already exists", spk.Model)
	}
	oldPaths, err := findSpeakerFiles(dir, oldModel)
	if err != nil {
		return err
	}
	// 確認した後に別のアプリが同じ名前の機種を作っても、それを書き換えたり、取り消しで消したりしないよう、必ず新規に作る
	newPath, err := a.createSpeakerFile(spk)
	if err != nil {
		return err
	}
	for i, path := range oldPaths {
		if err := os.Remove(path); err != nil && !os.IsNotExist(err) {
			if i == 0 {
				// 元の仕様はまだ全て残っている。新しい方を取り消して、変更前の状態へ戻す
				if undoErr := os.Remove(newPath); undoErr != nil {
					log.Printf("Warning: failed to undo rename %s: %v", newPath, undoErr)
				}
			}
			return fmt.Errorf("cannot remove the old speaker file: %w", err)
		}
	}
	return nil
}

// DeleteSpeaker deletes speaker spec file from library
func (a *App) DeleteSpeaker(model string) error {
	if strings.TrimSpace(model) == "" {
		return errors.New("empty model name")
	}
	a.libraryMu.Lock()
	defer a.libraryMu.Unlock()

	// ファイル名の一致ではなく、中身の Model が一致するファイルだけを(複数あれば全て)削除する。
	// (サニタイズ後の名前衝突で別機種のファイルを消さない／衝突回避の _1.json 等も対象にする)
	paths, err := findSpeakerFiles(a.getSpeakersDir(), model)
	if err != nil {
		return err
	}
	for _, path := range paths {
		if err := os.Remove(path); err != nil && !os.IsNotExist(err) {
			return err
		}
	}
	return nil // Already deleted
}

// findSpeakerFiles は、中身の Model が一致するスピーカー仕様 JSON のパスを全て返す。
// 読めないファイルがある場合は「該当なし」と誤認せず、エラーとして返す
// (削除成功の誤通知や、同一機種の重複ファイル作成を防ぐ)。JSON として壊れているファイルは対象外として読み飛ばす。
func findSpeakerFiles(dir, model string) ([]string, error) {
	files, err := os.ReadDir(dir)
	if err != nil {
		if os.IsNotExist(err) {
			return nil, nil
		}
		return nil, err
	}
	var found []string
	for _, f := range files {
		if f.IsDir() || !strings.HasSuffix(strings.ToLower(f.Name()), ".json") {
			continue
		}
		path := filepath.Join(dir, f.Name())
		data, err := os.ReadFile(path)
		if err != nil {
			return nil, fmt.Errorf("cannot read speaker file %s: %w", path, err)
		}
		var spk Speaker
		if json.Unmarshal(data, &spk) == nil && spk.Model == model {
			found = append(found, path)
		}
	}
	return found, nil
}

// writeFileAtomic は一時ファイルへ書いてから rename することで、
// 書込み中のクラッシュによる既存ファイルの破損を防ぐ。
func writeFileAtomic(path string, data []byte, perm os.FileMode) error {
	return writeAtomicFrom(path, bytes.NewReader(data), perm)
}

// writeAtomicFrom は writeFileAtomic の本体。r を最後まで読めた場合だけ path を置き換える。
func writeAtomicFrom(path string, r io.Reader, perm os.FileMode) error {
	// 既存ファイルがあればそのアクセス権を維持する
	existed := false
	if info, err := os.Stat(path); err == nil {
		existed = true
		perm = info.Mode().Perm()
	}
	tmpName, err := writeTemp(filepath.Dir(path), r, perm)
	if err != nil {
		return err
	}
	// Windows では他プロセス/読込中のハンドルと一時的に共有違反になるため、短くリトライする
	var placeErr error
	for i := 0; i < 5; i++ {
		if placeErr = replaceFile(tmpName, path); placeErr == nil {
			return nil
		}
		time.Sleep(40 * time.Millisecond)
	}
	if existed {
		if _, err := os.Lstat(path); os.IsNotExist(err) {
			// 置き換えの途中で元のファイルが無くなった。残っている唯一の内容なので、一時ファイルを消さない
			return fmt.Errorf("could not replace %s; the new content was kept in %s: %w", path, tmpName, placeErr)
		}
	}
	os.Remove(tmpName)
	return placeErr
}

// writeTemp は、r の内容を dir の中の一時ファイルへ書き、その名前を返す。失敗したら何も残さない。
func writeTemp(dir string, r io.Reader, perm os.FileMode) (string, error) {
	// 一時ファイル名に元の名前を含めない(長いファイル名で、一時ファイルだけが長さの上限を超えるのを防ぐ)
	tmp, err := os.CreateTemp(dir, ".csc-*.tmp")
	if err != nil {
		return "", err
	}
	name := tmp.Name()
	_, err = io.Copy(tmp, r)
	if closeErr := tmp.Close(); err == nil {
		err = closeErr
	}
	if err == nil {
		err = os.Chmod(name, perm)
	}
	if err != nil {
		os.Remove(name)
		return "", err
	}
	return name, nil
}

// publishNew は、path が無い場合だけ r の内容で作る。既にあれば何もせず false を返す。
// 完成した一時ファイルを移すので、書きかけのファイルが path として見えることはない。
func publishNew(path string, r io.Reader, perm os.FileMode) (bool, error) {
	if _, err := os.Lstat(path); err == nil {
		return false, nil
	}
	tmpName, err := writeTemp(filepath.Dir(path), r, perm)
	if err != nil {
		return false, err
	}
	if err := moveNoReplace(tmpName, path); err != nil {
		os.Remove(tmpName)
		if errors.Is(err, fs.ErrExist) {
			return false, nil
		}
		return false, err
	}
	return true, nil
}

// SaveResult は SaveProject の結果。Path が空なら、保存先の選択がキャンセルされた。
type SaveResult struct {
	Path         string `json:"path"`
	BlueprintURL string `json:"blueprintUrl"` // 実際に保存した図面の参照
	Warning      string `json:"warning"`      // 保存はできたが、利用者に知らせること(図面をコピーできなかったなど)
}

// SaveProject writes project data to specified path or prompts dialog if path is empty.
// Automatically copies blueprints to the project directory and translates them to relative.
// sourcePath は、今開いているプロジェクトファイルの場所(未保存なら空)。相対パスの図面を探す基準に使う。
func (a *App) SaveProject(path string, data string, sourcePath string) (SaveResult, error) {
	targetPath := path

	if targetPath == "" {
		// Native Save File Dialog
		texts := a.texts()
		selected, err := runtime.SaveFileDialog(a.ctx, runtime.SaveDialogOptions{
			Title:           texts.saveProject,
			DefaultFilename: "project.json",
			Filters: []runtime.FileFilter{
				{DisplayName: texts.projectFiles, Pattern: "*.json"},
			},
		})
		if err != nil || selected == "" {
			return SaveResult{}, err
		}
		targetPath = selected
	}
	result := SaveResult{Path: targetPath}

	var proj map[string]interface{}
	if err := json.Unmarshal([]byte(data), &proj); err == nil {
		if ref, ok := proj["blueprintUrl"].(string); ok && ref != "" {
			newRef, err := a.placeBlueprint(targetPath, sourcePath, ref)
			if err != nil {
				// 図面のためにプロジェクトの保存まで止めない。保存した上で知らせる
				log.Printf("Warning: failed to copy blueprint %s: %v", ref, err)
				result.Warning = "The blueprint image could not be copied to the project folder: " + err.Error()
			}
			result.BlueprintURL = newRef
			if newRef != ref {
				proj["blueprintUrl"] = newRef
				newData, err := json.MarshalIndent(proj, "", "  ")
				if err != nil {
					return SaveResult{}, err
				}
				data = string(newData)
			}
		}
	}

	if err := writeFileAtomic(targetPath, []byte(data), 0644); err != nil {
		return SaveResult{}, err
	}

	if err := a.AddRecentFile(targetPath); err != nil {
		log.Printf("Warning: failed to add project to recent files %s: %v", targetPath, err)
	}
	return result, nil
}

// placeBlueprint は、targetPath のプロジェクトから図面 ref を開けるようにし、保存すべき参照を返す。
// 失敗した場合も、エラーと一緒に、元の画像を指す(このPCでは開ける)参照を返す。
func (a *App) placeBlueprint(targetPath, sourcePath, ref string) (string, error) {
	if strings.HasPrefix(ref, "data:") {
		return ref, nil
	}
	full := ref
	if !isAbsoluteRef(ref) {
		if sourcePath == "" {
			// 元の場所が分からない(ドラッグ&ドロップで開いたなど)。保存先の隣にあれば、そのまま使える
			if _, err := os.Stat(filepath.Join(filepath.Dir(targetPath), ref)); err != nil {
				return ref, err
			}
			return ref, nil
		}
		if sameDir(filepath.Dir(sourcePath), filepath.Dir(targetPath)) {
			return ref, nil
		}
		abs, err := filepath.Abs(filepath.Join(filepath.Dir(sourcePath), ref))
		if err != nil {
			return ref, err
		}
		full = abs
	}
	name, err := a.CopyBlueprint(targetPath, full)
	if err != nil {
		return full, err
	}
	return name, nil
}

// isAbsoluteRef は、図面の参照が絶対パス(または data: などの URL)かを判定する。画面側の判定と揃える。
func isAbsoluteRef(ref string) bool {
	return filepath.IsAbs(ref) || strings.HasPrefix(ref, "/") || strings.HasPrefix(ref, `\`) || strings.Contains(ref, ":")
}

// sameDir は、書き方の違い(大文字小文字、短い名前など)によらず、同じフォルダかを判定する。
func sameDir(a, b string) bool {
	ia, errA := os.Stat(a)
	ib, errB := os.Stat(b)
	return errA == nil && errB == nil && os.SameFile(ia, ib)
}

// LoadProject reads project data from specified path or prompts dialog if path is empty
// Returns a JSON array/object: { "path": "...", "data": "..." }
func (a *App) LoadProject(path string) (map[string]string, error) {
	targetPath := path

	if targetPath == "" {
		// Native Open File Dialog
		texts := a.texts()
		selected, err := runtime.OpenFileDialog(a.ctx, runtime.OpenDialogOptions{
			Title: texts.openProject,
			Filters: []runtime.FileFilter{
				{DisplayName: texts.projectFiles, Pattern: "*.json"},
			},
		})
		if err != nil || selected == "" {
			return nil, err
		}
		targetPath = selected
	}

	data, err := os.ReadFile(targetPath)
	if err != nil {
		return nil, err
	}

	if err := a.AddRecentFile(targetPath); err != nil {
		log.Printf("Warning: failed to add loaded project to recent files %s: %v", targetPath, err)
	}
	return map[string]string{
		"path": targetPath,
		"data": string(data),
	}, nil
}

// SelectFile prompts file selector and returns absolute path
func (a *App) SelectFile(title string, filterName string, filterPattern string) (string, error) {
	selected, err := runtime.OpenFileDialog(a.ctx, runtime.OpenDialogOptions{
		Title: title,
		Filters: []runtime.FileFilter{
			{DisplayName: fmt.Sprintf("%s (%s)", filterName, filterPattern), Pattern: filterPattern},
		},
	})
	if err != nil {
		return "", err
	}
	return selected, nil
}

// GetRecentFiles returns list of recently opened project paths
func (a *App) GetRecentFiles() []string {
	conf := a.loadConfig()
	var history []string
	for _, p := range conf.RecentFiles {
		// Validate file exists before listing
		if _, err := os.Stat(p); err == nil {
			history = append(history, p)
		}
	}
	return history
}

// AddRecentFile registers new file path to history
func (a *App) AddRecentFile(path string) error {
	if path == "" {
		return nil
	}

	conf := a.loadConfig()

	// Extract recent files from config
	var history []string
	for _, p := range conf.RecentFiles {
		// Validate file exists before listing
		if _, err := os.Stat(p); err == nil {
			history = append(history, p)
		}
	}

	// Deduplicate
	var newHistory []string
	newHistory = append(newHistory, path)
	for _, p := range history {
		if strings.ToLower(p) != strings.ToLower(path) {
			newHistory = append(newHistory, p)
		}
	}

	// Limit to 10 items
	if len(newHistory) > 10 {
		newHistory = newHistory[:10]
	}

	conf.RecentFiles = newHistory
	return a.saveConfig(conf)
}

// SelectSpeakersFolder prompts user to select a new directory for speaker library
func (a *App) SelectSpeakersFolder() (string, error) {
	selected, err := runtime.OpenDirectoryDialog(a.ctx, runtime.OpenDialogOptions{
		Title: a.texts().selectSpeakers,
	})
	if err != nil {
		return "", err
	}
	if selected == "" {
		return "", nil // canceled
	}

	// Ensure selected directory exists
	if err := os.MkdirAll(selected, 0755); err != nil {
		return "", err
	}

	a.libraryMu.Lock()
	a.speakersDir = selected
	a.libraryMu.Unlock()

	// Save directory path to config
	conf := a.loadConfig()
	conf.SpeakersDir = selected
	if err := a.saveConfig(conf); err != nil {
		log.Printf("Warning: failed to save configuration: %v", err)
	}

	// Write default speaker profiles if the folder is empty
	files, err := os.ReadDir(selected)
	if err == nil && len(files) == 0 {
		a.writeDefaultSpeakers()
	}

	return selected, nil
}


// CopyBlueprint copies an image file to the project directory and returns the relative filename.
// 既存のコピーは上書きしない。内容が同じなら使い回し、違うなら連番を付けた別名で保存する
// (上書きすると、元に戻す操作や JSON の保存失敗のときに、前の図面へ戻れなくなる)。
func (a *App) CopyBlueprint(projectPath string, srcFullPath string) (string, error) {
	if projectPath == "" || srcFullPath == "" {
		return "", errors.New("invalid path arguments")
	}

	projectDir := filepath.Dir(projectPath)
	ext := filepath.Ext(srcFullPath)
	base := blueprintBase(strings.TrimSuffix(filepath.Base(projectPath), filepath.Ext(projectPath)), ext)

	input, err := os.ReadFile(srcFullPath)
	if err != nil {
		return "", err
	}

	for i := 1; i <= maxBlueprintCopies; i++ {
		destFilename := base + "_blueprint" + ext
		if i > 1 {
			destFilename = fmt.Sprintf("%s_blueprint_%d%s", base, i, ext)
		}
		destPath := filepath.Join(projectDir, destFilename)

		created, err := createExclusive(destPath, input)
		if err != nil {
			return "", err
		}
		if created {
			return destFilename, nil
		}
		// 既にある場合: 同じ内容なら使い回す。違う、または読めないなら次の番号を試す
		if existing, err := os.ReadFile(destPath); err == nil && bytes.Equal(existing, input) {
			return destFilename, nil
		}
	}
	return "", errors.New("cannot copy blueprint: no free filename")
}

// 図面のコピーに付ける連番の上限
const maxBlueprintCopies = 10000

// blueprintBase は、連番と拡張子を付けてもファイル名の上限を超えないよう、プロジェクト名を切り詰める。
// 上限は Windows が255文字、Linux などが255バイト。どちらにも収まるようバイト数で数え、文字の途中では切らない。
func blueprintBase(base, ext string) string {
	limit := 255 - len(fmt.Sprintf("_blueprint_%d", maxBlueprintCopies)) - len(ext)
	if len(base) <= limit {
		return base
	}
	end := 0
	for i, r := range base {
		if i+utf8.RuneLen(r) > limit {
			break
		}
		end = i + utf8.RuneLen(r)
	}
	return base[:end]
}

// createExclusive は path が無い場合だけ作成する。既にあれば何もせず false を返す。
func createExclusive(path string, data []byte) (bool, error) {
	f, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0644)
	if err != nil {
		if _, statErr := os.Lstat(path); statErr == nil {
			return false, nil
		}
		return false, err
	}
	_, err = f.Write(data)
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		os.Remove(path) // 自分が作った書きかけのファイルだけを片付ける
		return false, err
	}
	return true, nil
}

// LoadBlueprint reads blueprint image relative to projectPath or as absolute path directly
func (a *App) LoadBlueprint(projectPath string, relativePath string) (string, error) {
	if relativePath == "" {
		return "", errors.New("empty path")
	}

	var fullPath string
	if isAbsoluteRef(relativePath) {
		fullPath = relativePath
	} else if projectPath != "" {
		projectDir := filepath.Dir(projectPath)
		fullPath = filepath.Join(projectDir, relativePath)
	} else {
		return "", errors.New("cannot resolve relative path without project path")
	}

	data, err := os.ReadFile(fullPath)
	if err != nil {
		return "", err
	}

	ext := strings.ToLower(filepath.Ext(relativePath))
	mime := "image/png"
	switch ext {
	case ".jpg", ".jpeg":
		mime = "image/jpeg"
	case ".gif":
		mime = "image/gif"
	case ".bmp":
		mime = "image/bmp"
	case ".svg":
		mime = "image/svg+xml"
	}

	encoded := base64.StdEncoding.EncodeToString(data)
	return fmt.Sprintf("data:%s;base64,%s", mime, encoded), nil
}

// OpenSpeakersFolder opens the Speakers directory in OS file explorer
func (a *App) OpenSpeakersFolder() {
	dir := a.getSpeakersDir()
	var cmd *exec.Cmd

	switch stdRuntime.GOOS {
	case "windows":
		cmd = exec.Command("explorer", dir)
	case "darwin":
		cmd = exec.Command("open", dir)
	case "linux":
		cmd = exec.Command("xdg-open", dir)
	default:
		// Fallback to Wails default URL opener if OS is unknown
		runtime.BrowserOpenURL(a.ctx, dir)
		return
	}

	_ = cmd.Start()
}


