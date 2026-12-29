package main

import (
	"encoding/json"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"reflect"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"unicode/utf8"
)

func setupTestApp(t *testing.T) (*App, string) {
	tmpDir, err := os.MkdirTemp("", "csc-test-*")
	if err != nil {
		t.Fatalf("failed to create temp dir: %v", err)
	}

	app := NewApp()
	app.appDir = tmpDir
	app.speakersDir = filepath.Join(tmpDir, "Speakers")
	app.configFile = filepath.Join(tmpDir, "config.json")
	app.initAppDirectories()

	return app, tmpDir
}

func TestGetLibrary(t *testing.T) {
	app, tmpDir := setupTestApp(t)
	defer os.RemoveAll(tmpDir)

	lib := app.GetLibrary()
	if len(lib) != 3 {
		t.Errorf("expected 3 default speakers, got %d", len(lib))
	}

	// Verify one of the speakers
	found := false
	for _, spk := range lib {
		if spk.Model == "Ceiling SP 1" {
			found = true
			break
		}
	}
	if !found {
		t.Error("expected Ceiling SP 1 to be in library")
	}
}

func TestSaveAndDeleteSpeaker(t *testing.T) {
	app, tmpDir := setupTestApp(t)
	defer os.RemoveAll(tmpDir)

	newSpk := Speaker{
		Model:       "Custom Test SP",
		Type:        "full-range",
		Sensitivity: 88.0,
	}

	err := app.SaveSpeaker(newSpk)
	if err != nil {
		t.Fatalf("SaveSpeaker failed: %v", err)
	}

	// Verify saved in file system
	spkPath := filepath.Join(app.getSpeakersDir(), "Custom Test SP.json")
	if _, err := os.Stat(spkPath); os.IsNotExist(err) {
		t.Error("speaker file does not exist after SaveSpeaker")
	}

	// Check Library
	lib := app.GetLibrary()
	if len(lib) != 4 {
		t.Errorf("expected 4 speakers, got %d", len(lib))
	}

	// Delete
	err = app.DeleteSpeaker("Custom Test SP")
	if err != nil {
		t.Fatalf("DeleteSpeaker failed: %v", err)
	}

	if _, err := os.Stat(spkPath); !os.IsNotExist(err) {
		t.Error("speaker file still exists after DeleteSpeaker")
	}
}

func TestMigrateLegacyData(t *testing.T) {
	oldDir := t.TempDir()
	newDir := t.TempDir()
	os.MkdirAll(filepath.Join(oldDir, "Speakers"), 0755)
	os.WriteFile(filepath.Join(oldDir, "config.json"), []byte(`{"recentFiles":[]}`), 0644)
	os.WriteFile(filepath.Join(oldDir, "Speakers", "X.json"), []byte(`{"Model":"X"}`), 0644)
	os.WriteFile(filepath.Join(oldDir, "Speakers", "note.txt"), []byte("n"), 0644)
	// 新側に既にあるファイルは上書きされない
	os.MkdirAll(filepath.Join(newDir, "Speakers"), 0755)
	os.WriteFile(filepath.Join(newDir, "config.json"), []byte(`{"keep":true}`), 0644)

	migrateLegacyData(oldDir, newDir)

	if b, _ := os.ReadFile(filepath.Join(newDir, "config.json")); string(b) != `{"keep":true}` {
		t.Errorf("existing config was overwritten: %s", b)
	}
	if _, err := os.Stat(filepath.Join(newDir, "Speakers", "X.json")); err != nil {
		t.Error("X.json was not migrated")
	}
	if _, err := os.Stat(filepath.Join(newDir, "Speakers", "note.txt")); err == nil {
		t.Error("non-json file should not be migrated")
	}
	if !isDirWritable(newDir) {
		t.Error("temp dir should be writable")
	}
}

// サニタイズ後のファイル名が衝突する別機種を、誤って削除しないこと
func TestDeleteSpeakerDoesNotRemoveCollidingModel(t *testing.T) {
	app, tmpDir := setupTestApp(t)
	defer os.RemoveAll(tmpDir)

	// "A/B" と "A_B" は同じ A_B.json に写る
	if err := app.SaveSpeaker(Speaker{Model: "A_B", Sensitivity: 80}); err != nil {
		t.Fatal(err)
	}
	if err := app.SaveSpeaker(Speaker{Model: "A/B", Sensitivity: 81}); err != nil {
		t.Fatal(err)
	}

	// "A/B" を削除しても "A_B" は残る
	if err := app.DeleteSpeaker("A/B"); err != nil {
		t.Fatal(err)
	}
	var models []string
	for _, s := range app.GetLibrary() {
		models = append(models, s.Model)
	}
	joined := strings.Join(models, ",")
	if !strings.Contains(joined, "A_B") {
		t.Errorf("A_B was wrongly deleted: %v", models)
	}
	if strings.Contains(joined, "A/B") {
		t.Errorf("A/B should be deleted: %v", models)
	}
}

// 衝突モデルを再保存しても重複ファイルが増えず、削除で完全に消えること
func TestResaveCollidingModelUpdatesInPlace(t *testing.T) {
	app, tmpDir := setupTestApp(t)
	defer os.RemoveAll(tmpDir)

	app.SaveSpeaker(Speaker{Model: "A_B", Sensitivity: 80})
	app.SaveSpeaker(Speaker{Model: "A/B", Sensitivity: 81})
	before := len(app.GetLibrary())

	if err := app.SaveSpeaker(Speaker{Model: "A/B", Sensitivity: 95}); err != nil {
		t.Fatal(err)
	}
	lib := app.GetLibrary()
	if len(lib) != before {
		t.Fatalf("re-save created a duplicate: before=%d after=%d", before, len(lib))
	}
	for _, s := range lib {
		if s.Model == "A/B" && s.Sensitivity != 95 {
			t.Errorf("A/B was not updated in place: %v", s.Sensitivity)
		}
	}
	if err := app.DeleteSpeaker("A/B"); err != nil {
		t.Fatal(err)
	}
	for _, s := range app.GetLibrary() {
		if s.Model == "A/B" {
			t.Error("A/B still present after delete")
		}
	}
}

// 移行は一度だけ。新側で削除した機種が再移行で復活しないこと
func TestMigrateLegacyDataRunsOnce(t *testing.T) {
	oldDir := t.TempDir()
	newDir := t.TempDir()
	os.MkdirAll(filepath.Join(oldDir, "Speakers"), 0755)
	os.WriteFile(filepath.Join(oldDir, "Speakers", "X.json"), []byte(`{"Model":"X"}`), 0644)

	migrateLegacyData(oldDir, newDir)
	os.Remove(filepath.Join(newDir, "Speakers", "X.json"))
	migrateLegacyData(oldDir, newDir)

	if _, err := os.Stat(filepath.Join(newDir, "Speakers", "X.json")); err == nil {
		t.Error("deleted speaker was resurrected by a second migration")
	}
}

// 上書き保存で既存ファイルの内容が置き換わり、一時ファイルが残らないこと
func TestWriteFileAtomicReplacesAndLeavesNoTemp(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "p.json")
	os.WriteFile(path, []byte("old"), 0644)
	if err := writeFileAtomic(path, []byte("new"), 0644); err != nil {
		t.Fatal(err)
	}
	if b, _ := os.ReadFile(path); string(b) != "new" {
		t.Errorf("content = %q", b)
	}
	entries, _ := os.ReadDir(dir)
	if len(entries) != 1 {
		t.Errorf("temp file left behind: %d entries", len(entries))
	}
}

// 移行に失敗した場合は完了マーカーを書かず、障害解消後に再試行できること
func TestMigrateLegacyDataRetriesAfterFailure(t *testing.T) {
	oldDir := t.TempDir()
	newDir := t.TempDir()
	os.MkdirAll(filepath.Join(oldDir, "Speakers"), 0755)
	os.WriteFile(filepath.Join(oldDir, "Speakers", "X.json"), []byte(`{"Model":"X"}`), 0644)
	// 移行先 Speakers を通常ファイルにして MkdirAll を失敗させる
	os.WriteFile(filepath.Join(newDir, "Speakers"), []byte("not a dir"), 0644)

	migrateLegacyData(oldDir, newDir)
	if _, err := os.Stat(filepath.Join(newDir, ".migrated")); err == nil {
		t.Fatal("marker must not be written when migration failed")
	}

	os.Remove(filepath.Join(newDir, "Speakers"))
	migrateLegacyData(oldDir, newDir)
	if _, err := os.Stat(filepath.Join(newDir, "Speakers", "X.json")); err != nil {
		t.Error("migration was not retried after the failure was resolved")
	}
}

// 既存ファイルのアクセス権が上書き保存で変わらないこと(Unix系のみ意味がある)
func TestWriteFileAtomicKeepsMode(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("POSIX permission bits are not meaningful on Windows")
	}
	path := filepath.Join(t.TempDir(), "p.json")
	os.WriteFile(path, []byte("old"), 0600)
	if err := writeFileAtomic(path, []byte("new"), 0644); err != nil {
		t.Fatal(err)
	}
	info, _ := os.Stat(path)
	if info.Mode().Perm() != 0600 {
		t.Errorf("mode changed to %v", info.Mode().Perm())
	}
}

func TestSaveProjectWithBlueprint(t *testing.T) {
	app, tmpDir := setupTestApp(t)
	defer os.RemoveAll(tmpDir)

	// Create a dummy blueprint image file in temp directory (not project directory)
	dummyImgDir, _ := os.MkdirTemp("", "csc-img-*")
	defer os.RemoveAll(dummyImgDir)
	dummyImgPath := filepath.Join(dummyImgDir, "my-layout.png")
	err := os.WriteFile(dummyImgPath, []byte("fake png content"), 0644)
	if err != nil {
		t.Fatalf("failed to write dummy image: %v", err)
	}

	// Create project JSON data with absolute blueprint path
	projectData := map[string]interface{}{
		"projectName":  "Test Save Proj",
		"blueprintUrl": dummyImgPath,
		"speakers":     []interface{}{},
	}
	projJSON, _ := json.Marshal(projectData)

	// Save project (specify the project path)
	projFilePath := filepath.Join(tmpDir, "myproject.json")
	saved, err := app.SaveProject(projFilePath, string(projJSON), "")
	if err != nil {
		t.Fatalf("SaveProject failed: %v", err)
	}

	if saved.Path != projFilePath || saved.Warning != "" {
		t.Errorf("unexpected save result: %+v", saved)
	}

	// Verify blueprint is copied to project directory
	expectedImgPath := filepath.Join(tmpDir, "myproject_blueprint.png")
	if _, err := os.Stat(expectedImgPath); os.IsNotExist(err) {
		t.Error("blueprint image not copied to project directory")
	}

	// Read saved project file and verify it was modified to relative path
	savedBytes, err := os.ReadFile(projFilePath)
	if err != nil {
		t.Fatalf("failed to read saved project: %v", err)
	}

	var savedProj map[string]interface{}
	json.Unmarshal(savedBytes, &savedProj)
	
	blueprintUrl, ok := savedProj["blueprintUrl"].(string)
	if !ok {
		t.Fatal("blueprintUrl is missing or not a string in saved project")
	}

	if blueprintUrl != "myproject_blueprint.png" {
		t.Errorf("expected relative blueprintUrl 'myproject_blueprint.png', got '%s'", blueprintUrl)
	}
}

func TestLoadBlueprint(t *testing.T) {
	app, tmpDir := setupTestApp(t)
	defer os.RemoveAll(tmpDir)

	// Create relative blueprint file in project dir
	imgContent := []byte{0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A} // Minimal PNG signature bytes
	projFilePath := filepath.Join(tmpDir, "myproject.json")
	imgPath := filepath.Join(tmpDir, "blueprint.png")
	err := os.WriteFile(imgPath, imgContent, 0644)
	if err != nil {
		t.Fatalf("failed to write blueprint: %v", err)
	}

	// Load relative
	dataURI, err := app.LoadBlueprint(projFilePath, "blueprint.png")
	if err != nil {
		t.Fatalf("LoadBlueprint failed for relative path: %v", err)
	}

	if !strings.HasPrefix(dataURI, "data:image/png;base64,") {
		t.Errorf("expected data URI format, got %s", dataURI)
	}

	// Load absolute
	dataURIAbs, err := app.LoadBlueprint("", imgPath)
	if err != nil {
		t.Fatalf("LoadBlueprint failed for absolute path: %v", err)
	}

	if dataURIAbs != dataURI {
		t.Errorf("expected same data URI for absolute load, got %s", dataURIAbs)
	}
}

// 図面を差し替えて保存しても、前の図面のコピーは残ること(元に戻す操作や、JSON の保存失敗で前の図面へ戻れるように)
func TestSaveProjectKeepsPreviousBlueprintCopy(t *testing.T) {
	app, tmpDir := setupTestApp(t)
	defer os.RemoveAll(tmpDir)
	imgDir := t.TempDir()
	imgA := filepath.Join(imgDir, "a.png")
	imgB := filepath.Join(imgDir, "b.png")
	os.WriteFile(imgA, []byte("image A"), 0644)
	os.WriteFile(imgB, []byte("image B"), 0644)
	projPath := filepath.Join(tmpDir, "proj.json")

	save := func(img string) string {
		t.Helper()
		in, _ := json.Marshal(map[string]interface{}{"blueprintUrl": img})
		if _, err := app.SaveProject(projPath, string(in), projPath); err != nil {
			t.Fatal(err)
		}
		out, err := os.ReadFile(projPath)
		if err != nil {
			t.Fatal(err)
		}
		var got map[string]interface{}
		if err := json.Unmarshal(out, &got); err != nil {
			t.Fatal(err)
		}
		return got["blueprintUrl"].(string)
	}

	relA := save(imgA)
	relB := save(imgB)
	if relA == relB {
		t.Fatalf("both blueprints were saved as %q", relA)
	}
	if b, _ := os.ReadFile(filepath.Join(tmpDir, relA)); string(b) != "image A" {
		t.Errorf("previous blueprint was changed to %q", b)
	}
	if b, _ := os.ReadFile(filepath.Join(tmpDir, relB)); string(b) != "image B" {
		t.Errorf("new blueprint content = %q", b)
	}
	// 同じ内容なら既存のコピーを使い、保存のたびにファイルを増やさない
	if again := save(imgA); again != relA {
		t.Errorf("identical blueprint was copied again as %q, want %q", again, relA)
	}
}
// 途中で読込みに失敗する入力(容量不足などで、途中までしか書けない状況の代わり)
type failingReader struct{ sent bool }

func (r *failingReader) Read(p []byte) (int, error) {
	if !r.sent {
		r.sent = true
		return copy(p, "partial"), nil
	}
	return 0, errors.New("simulated failure")
}

// 移行のコピーが途中で失敗しても書きかけを残さず、次回に完全な内容でやり直せること
func TestPublishIfMissingLeavesNoPartialFile(t *testing.T) {
	dir := t.TempDir()
	dst := filepath.Join(dir, "X.json")
	if err := publishIfMissing(dst, &failingReader{}); err == nil {
		t.Fatal("expected an error")
	}
	if entries, _ := os.ReadDir(dir); len(entries) != 0 {
		t.Fatalf("partial or temp file left behind: %v", entries)
	}
	if err := publishIfMissing(dst, strings.NewReader("complete")); err != nil {
		t.Fatal(err)
	}
	if b, _ := os.ReadFile(dst); string(b) != "complete" {
		t.Errorf("content = %q", b)
	}
	// 既にあるファイルは上書きしない
	if err := publishIfMissing(dst, strings.NewReader("other")); err != nil {
		t.Fatal(err)
	}
	if b, _ := os.ReadFile(dst); string(b) != "complete" {
		t.Errorf("existing file was overwritten: %q", b)
	}
}

// ファイル名が上限(255文字)に近くても保存できること
func TestWriteFileAtomicLongName(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, strings.Repeat("a", 250)+".json")
	if err := os.WriteFile(path, []byte("probe"), 0644); err != nil {
		t.Skipf("filesystem does not support this name: %v", err)
	}
	if err := writeFileAtomic(path, []byte("new"), 0644); err != nil {
		t.Fatal(err)
	}
}
func speakerFiles(t *testing.T, app *App, model string) []string {
	t.Helper()
	paths, err := findSpeakerFiles(app.getSpeakersDir(), model)
	if err != nil {
		t.Fatal(err)
	}
	return paths
}

// サニタイズ後に同じファイル名になる機種を同時に保存しても、1つも失われないこと
func TestSaveSpeakerConcurrentCollisions(t *testing.T) {
	app, tmpDir := setupTestApp(t)
	defer os.RemoveAll(tmpDir)

	models := []string{"X/Y", "X_Y", "X:Y", "X*Y", "X?Y", "X|Y", "X<Y", "X>Y"}
	for round := 0; round < 20; round++ {
		var wg sync.WaitGroup
		errs := make(chan error, len(models))
		for _, m := range models {
			wg.Add(1)
			go func() {
				defer wg.Done()
				errs <- app.SaveSpeaker(Speaker{Model: m, Sensitivity: 90})
			}()
		}
		wg.Wait()
		close(errs)
		for err := range errs {
			if err != nil {
				t.Fatal(err)
			}
		}
		for _, m := range models {
			if n := len(speakerFiles(t, app, m)); n != 1 {
				t.Fatalf("round %d: %q is stored in %d files, want 1", round, m, n)
			}
			if err := app.DeleteSpeaker(m); err != nil {
				t.Fatal(err)
			}
		}
	}
}

// 既にあるファイルは上書きせず、並行して作っても成功するのは1つだけであること
// (もう1つ起動したアプリとの競合は、アプリ内の鍵では防げないため、この性質で防ぐ)
func TestPublishNewNeverOverwrites(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "a.json")
	var wg sync.WaitGroup
	var wins atomic.Int32
	for i := 0; i < 16; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			created, err := publishNew(path, strings.NewReader("x"), 0644)
			if err != nil {
				t.Error(err)
			}
			if created {
				wins.Add(1)
			}
		}()
	}
	wg.Wait()
	if wins.Load() != 1 {
		t.Errorf("%d writers created the same file, want 1", wins.Load())
	}
	if entries, _ := os.ReadDir(dir); len(entries) != 1 {
		t.Errorf("temp files left behind: %v", entries)
	}
	src := filepath.Join(dir, "src")
	os.WriteFile(src, []byte("other"), 0644)
	if err := moveNoReplace(src, path); !errors.Is(err, fs.ErrExist) {
		t.Errorf("moveNoReplace onto an existing file: err = %v, want ErrExist", err)
	}
	if b, _ := os.ReadFile(path); string(b) != "x" {
		t.Errorf("existing file was overwritten: %q", b)
	}
}

func TestRenameSpeaker(t *testing.T) {
	app, tmpDir := setupTestApp(t)
	defer os.RemoveAll(tmpDir)
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	must(app.SaveSpeaker(Speaker{Model: "Old", Sensitivity: 88}))
	must(app.SaveSpeaker(Speaker{Model: "Taken", Sensitivity: 70}))

	must(app.RenameSpeaker("Old", Speaker{Model: "New", Sensitivity: 91}))
	if len(speakerFiles(t, app, "Old")) != 0 || len(speakerFiles(t, app, "New")) != 1 {
		t.Fatal("rename did not replace the old speaker")
	}

	// 別の機種が使っている名前へは変更せず、どちらの仕様も残す
	if err := app.RenameSpeaker("New", Speaker{Model: "Taken", Sensitivity: 91}); err == nil {
		t.Fatal("rename onto another speaker must fail")
	}
	for _, s := range app.GetLibrary() {
		if s.Model == "Taken" && s.Sensitivity != 70 {
			t.Errorf("another speaker was overwritten: %v", s.Sensitivity)
		}
	}
	if len(speakerFiles(t, app, "New")) != 1 {
		t.Error("the original speaker was lost")
	}

	// 大文字と小文字だけの変更(Windows では同じファイル名になる)でも失われない
	must(app.RenameSpeaker("New", Speaker{Model: "NEW", Sensitivity: 91}))
	if len(speakerFiles(t, app, "New")) != 0 || len(speakerFiles(t, app, "NEW")) != 1 {
		t.Error("case-only rename failed")
	}
}

// 新しい名前で保存できないときは、元の仕様が残ること
func TestRenameSpeakerKeepsOldWhenSaveFails(t *testing.T) {
	app, tmpDir := setupTestApp(t)
	defer os.RemoveAll(tmpDir)
	if err := app.SaveSpeaker(Speaker{Model: "Old"}); err != nil {
		t.Fatal(err)
	}
	for _, bad := range []string{"", "  ", strings.Repeat("n", 300)} {
		if err := app.RenameSpeaker("Old", Speaker{Model: bad}); err == nil {
			t.Errorf("rename to %.10q must fail", bad)
		}
		if len(speakerFiles(t, app, "Old")) != 1 {
			t.Fatalf("old speaker was lost after a failed rename to %.10q", bad)
		}
	}
}

// プロジェクトファイルに書かれた図面の参照を返す
func savedBlueprint(t *testing.T, projPath string) string {
	t.Helper()
	b, err := os.ReadFile(projPath)
	if err != nil {
		t.Fatal(err)
	}
	var got struct {
		BlueprintURL string `json:"blueprintUrl"`
	}
	if err := json.Unmarshal(b, &got); err != nil {
		t.Fatal(err)
	}
	return got.BlueprintURL
}

// 別のフォルダへ「名前を付けて保存」しても、相対パスの図面を保存先から開けること
func TestSaveProjectAsCopiesRelativeBlueprint(t *testing.T) {
	app, tmpDir := setupTestApp(t)
	defer os.RemoveAll(tmpDir)
	oldDir, newDir := t.TempDir(), t.TempDir()
	os.WriteFile(filepath.Join(oldDir, "old_blueprint.png"), []byte("floor plan"), 0644)
	data := `{"blueprintUrl":"old_blueprint.png"}`
	oldPath := filepath.Join(oldDir, "old.json")
	newPath := filepath.Join(newDir, "new.json")

	res, err := app.SaveProject(newPath, data, oldPath)
	if err != nil {
		t.Fatal(err)
	}
	ref := savedBlueprint(t, newPath)
	if filepath.IsAbs(ref) || res.BlueprintURL != ref || res.Warning != "" {
		t.Errorf("ref = %q, result = %+v", ref, res)
	}
	if b, _ := os.ReadFile(filepath.Join(newDir, ref)); string(b) != "floor plan" {
		t.Errorf("blueprint was not copied next to the new project: %q", b)
	}

	// 同じフォルダの中での別名保存では、既にある図面をそのまま使い、コピーを増やさない
	if _, err := app.SaveProject(filepath.Join(oldDir, "second.json"), data, oldPath); err != nil {
		t.Fatal(err)
	}
	if got := savedBlueprint(t, filepath.Join(oldDir, "second.json")); got != "old_blueprint.png" {
		t.Errorf("same-folder save changed the reference to %q", got)
	}
}

// 図面をコピーできなくても、プロジェクトは保存し、警告を返すこと
func TestSaveProjectWarnsWhenBlueprintIsMissing(t *testing.T) {
	app, tmpDir := setupTestApp(t)
	defer os.RemoveAll(tmpDir)
	oldPath := filepath.Join(t.TempDir(), "old.json")
	for name, tc := range map[string]struct{ ref, source string }{
		"absolute":                {filepath.Join(tmpDir, "gone.png"), ""},
		"relative":                {"gone.png", oldPath},
		"relative without source": {"gone.png", ""},
	} {
		target := filepath.Join(t.TempDir(), "p.json")
		in, _ := json.Marshal(map[string]interface{}{"projectName": name, "blueprintUrl": tc.ref})
		res, err := app.SaveProject(target, string(in), tc.source)
		if err != nil {
			t.Fatalf("%s: project was not saved: %v", name, err)
		}
		if res.Warning == "" {
			t.Errorf("%s: no warning was returned", name)
		}
		if got := savedBlueprint(t, target); got != res.BlueprintURL {
			t.Errorf("%s: file has %q but result says %q", name, got, res.BlueprintURL)
		}
	}
}

// 長いプロジェクト名でも、差し替えた図面をコピーできること
func TestCopyBlueprintLongProjectName(t *testing.T) {
	app, tmpDir := setupTestApp(t)
	defer os.RemoveAll(tmpDir)
	for _, base := range []string{strings.Repeat("a", 248), strings.Repeat("図", 80), strings.Repeat("a", 239) + "図図"} {
		dir := t.TempDir()
		projPath := filepath.Join(dir, base+".json")
		if err := os.WriteFile(projPath, []byte("{}"), 0644); err != nil {
			t.Logf("skipped: the filesystem does not support this name: %v", err)
			continue
		}
		for i := 0; i < 3; i++ {
			img := filepath.Join(tmpDir, "img.png")
			os.WriteFile(img, []byte{byte(i)}, 0644)
			name, err := app.CopyBlueprint(projPath, img)
			if err != nil {
				t.Fatalf("copy %d: %v", i, err)
			}
			if !utf8.ValidString(name) || len(name) > 255 {
				t.Errorf("bad filename: %q", name)
			}
			if b, _ := os.ReadFile(filepath.Join(dir, name)); len(b) != 1 || b[0] != byte(i) {
				t.Errorf("copy %d has wrong content %v", i, b)
			}
		}
	}
}

// プロジェクトに入っている仕様で、ライブラリの同名の機種を書き換えないこと
func TestAddMissingSpeakerKeepsExisting(t *testing.T) {
	app, tmpDir := setupTestApp(t)
	defer os.RemoveAll(tmpDir)
	if err := app.SaveSpeaker(Speaker{Model: "Mine", Sensitivity: 88}); err != nil {
		t.Fatal(err)
	}
	for _, spk := range []Speaker{{Model: "Mine", Sensitivity: 99}, {Model: "Other", Sensitivity: 77}} {
		got, err := app.AddMissingSpeaker(spk)
		if err != nil {
			t.Fatal(err)
		}
		// 画面側は、この戻り値を手元のライブラリとして扱う
		if want := map[string]float64{"Mine": 88, "Other": 77}[spk.Model]; got.Sensitivity != want {
			t.Errorf("%s: returned %v, want the stored value %v", spk.Model, got.Sensitivity, want)
		}
	}
	got := map[string]float64{}
	for _, s := range app.GetLibrary() {
		got[s.Model] = s.Sensitivity
	}
	if got["Mine"] != 88 || got["Other"] != 77 {
		t.Errorf("library = %v, want Mine 88 and Other 77", got)
	}
}

// CSV の取り込みで生じる小数の仕様(115度×0.9 など)も保存でき、値が変わらないこと
func TestSpeakerKeepsFractionalSpecs(t *testing.T) {
	app, tmpDir := setupTestApp(t)
	defer os.RemoveAll(tmpDir)
	var spk Speaker
	in := `{"Model":"F","Profiles":{"f2k":103.5},"FreqResponse":{"min":62.5,"max":16000},"Specs":[{"start":31.5,"end":63}]}`
	if err := json.Unmarshal([]byte(in), &spk); err != nil {
		t.Fatal(err)
	}
	if err := app.SaveSpeaker(spk); err != nil {
		t.Fatal(err)
	}
	for _, s := range app.GetLibrary() {
		if s.Model != "F" {
			continue
		}
		if s.Profiles["f2k"] != 103.5 || s.FreqResponse.Min != 62.5 || len(s.Specs) != 1 || s.Specs[0].Start != 31.5 {
			t.Errorf("values changed: %+v", s)
		}
		return
	}
	t.Fatal("the speaker is missing from the library")
}

// 未保存の変更があるときだけ確認し、「Yes」以外では閉じないこと
func TestShouldKeepOpen(t *testing.T) {
	for _, tc := range []struct {
		name    string
		unsaved bool
		answer  string
		err     error
		asked   bool
		keep    bool
	}{
		{"saved", false, "", nil, false, false},
		{"discard", true, "Yes", nil, true, false},
		{"cancel", true, "No", nil, true, true},
		{"dialog closed", true, "", nil, true, true},
		{"dialog failed", true, "", errors.New("no window"), true, true},
	} {
		app := NewApp()
		app.SetUnsaved(1, tc.unsaved)
		asked := false
		keep := app.shouldKeepOpen(func() (string, error) { asked = true; return tc.answer, tc.err })
		if keep != tc.keep || asked != tc.asked {
			t.Errorf("%s: keep = %v, asked = %v", tc.name, keep, asked)
		}
	}
}

// 順序が入れ替わって届いた古い通知で、未保存の状態が消えないこと
func TestSetUnsavedIgnoresOlderNotice(t *testing.T) {
	app := NewApp()
	app.SetUnsaved(2, true)
	app.SetUnsaved(1, false)
	if !app.hasUnsaved() {
		t.Error("an older notice cleared the unsaved state")
	}
	app.SetUnsaved(3, false)
	if app.hasUnsaved() {
		t.Error("a newer notice was ignored")
	}
}

// 新規作成の経路は、別のアプリが先に作った同じ名前の機種を書き換えないこと
func TestCreateSpeakerFileNeverOverwrites(t *testing.T) {
	app, tmpDir := setupTestApp(t)
	defer os.RemoveAll(tmpDir)
	first, err := app.createSpeakerFile(Speaker{Model: "Same", Sensitivity: 1})
	if err != nil {
		t.Fatal(err)
	}
	before, _ := os.ReadFile(first)
	second, err := app.createSpeakerFile(Speaker{Model: "Same", Sensitivity: 2})
	if err != nil {
		t.Fatal(err)
	}
	if after, _ := os.ReadFile(first); second == first || string(after) != string(before) {
		t.Error("an existing speaker file was overwritten")
	}
}

// 260文字を超える深いフォルダでも、新規作成と上書きができること
func TestSaveInDeepFolder(t *testing.T) {
	dir := t.TempDir()
	for len(dir) < 400 {
		dir = filepath.Join(dir, strings.Repeat("d", 60))
	}
	if err := os.MkdirAll(dir, 0755); err != nil {
		t.Skipf("deep folders are not supported here: %v", err)
	}
	path := filepath.Join(dir, "p.json")
	if created, err := publishNew(path, strings.NewReader("old"), 0644); err != nil || !created {
		t.Fatalf("created = %v, err = %v", created, err)
	}
	if err := writeFileAtomic(path, []byte("new"), 0644); err != nil {
		t.Fatal(err)
	}
	if b, _ := os.ReadFile(path); string(b) != "new" {
		t.Errorf("content = %q", b)
	}
	if entries, _ := os.ReadDir(dir); len(entries) != 1 {
		t.Errorf("temp files left behind: %v", entries)
	}
}

func TestDialogMessagesAreComplete(t *testing.T) {
	for _, lang := range []string{"en", "ja"} {
		texts, ok := dialogMessages[lang]
		if !ok {
			t.Fatalf("no dialog texts for %q", lang)
		}
		v := reflect.ValueOf(texts)
		for i := 0; i < v.NumField(); i++ {
			if strings.TrimSpace(v.Field(i).String()) == "" {
				t.Errorf("%s: %s is empty", lang, v.Type().Field(i).Name)
			}
		}
	}
}

func TestSetLanguage(t *testing.T) {
	app := NewApp()
	if got := app.texts(); got != dialogMessages["en"] {
		t.Errorf("default language should be English, got %+v", got)
	}
	app.SetLanguage(2, "ja")
	app.SetLanguage(1, "en") // 遅れて届いた古い通知
	app.SetLanguage(3, "fr") // 知らない言語
	if got := app.texts(); got != dialogMessages["ja"] {
		t.Errorf("expected Japanese, got %+v", got)
	}
	app.SetLanguage(3, "en")
	if got := app.texts(); got != dialogMessages["en"] {
		t.Errorf("expected English, got %+v", got)
	}
}
