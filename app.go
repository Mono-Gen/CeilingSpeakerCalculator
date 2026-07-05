package main

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	stdRuntime "runtime"
	"strings"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

type FreqBounds struct {
	Min int `json:"min"`
	Max int `json:"max"`
}

type SpecBand struct {
	Start int     `json:"start"`
	End   int     `json:"end"`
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
	Profiles     map[string]int `json:"Profiles"`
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
	return os.WriteFile(confPath, data, 0644)
}

// App struct
type App struct {
	ctx         context.Context
	appDir      string
	speakersDir string
	configFile  string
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

// AppDirectories paths
func (a *App) getAppDir() string {
	if a.appDir != "" {
		return a.appDir
	}
	exePath, err := os.Executable()
	if err != nil {
		return "."
	}
	return filepath.Dir(exePath)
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
			Profiles:     map[string]int{"broadband": 150, "f1k": 150, "f2k": 135, "f4k": 112},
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
			Profiles:     map[string]int{"broadband": 180, "f1k": 180, "f2k": 180, "f4k": 180},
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
			Profiles:     map[string]int{"broadband": 100, "f1k": 100, "f2k": 90, "f4k": 80},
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
	if strings.TrimSpace(spk.Model) == "" {
		return errors.New("invalid speaker model name")
	}

	filename := sanitizeFilename(spk.Model) + ".json"
	path := filepath.Join(a.getSpeakersDir(), filename)

	// Check if file already exists with a different model name to prevent accidental overwrites
	if existingData, err := os.ReadFile(path); err == nil {
		var existingSpk Speaker
		if json.Unmarshal(existingData, &existingSpk) == nil {
			if existingSpk.Model != spk.Model {
				// Model names differ, but sanitized filenames collide. Add a numerical suffix.
				resolved := false
				for i := 1; i <= 100; i++ {
					altFilename := fmt.Sprintf("%s_%d.json", sanitizeFilename(spk.Model), i)
					altPath := filepath.Join(a.getSpeakersDir(), altFilename)
					if _, err := os.Stat(altPath); os.IsNotExist(err) {
						path = altPath
						resolved = true
						break
					}
				}
				if !resolved {
					return errors.New("cannot save speaker: filename collision could not be resolved safely")
				}
			}
		}
	}

	data, err := json.MarshalIndent(spk, "", "  ")
	if err != nil {
		return err
	}

	return os.WriteFile(path, data, 0644)
}

// DeleteSpeaker deletes speaker spec file from library
func (a *App) DeleteSpeaker(model string) error {
	if strings.TrimSpace(model) == "" {
		return errors.New("empty model name")
	}

	filename := sanitizeFilename(model) + ".json"
	path := filepath.Join(a.getSpeakersDir(), filename)

	// Check if file exists before deletion
	if _, err := os.Stat(path); os.IsNotExist(err) {
		return nil // Already deleted
	}

	return os.Remove(path)
}

// SaveProject writes project data to specified path or prompts dialog if path is empty.
// Automatically copies absolute blueprint paths to the project directory and translates them to relative.
func (a *App) SaveProject(path string, data string) (string, error) {
	targetPath := path

	if targetPath == "" {
		// Native Save File Dialog
		selected, err := runtime.SaveFileDialog(a.ctx, runtime.SaveDialogOptions{
			Title:           "Save Project",
			DefaultFilename: "project.json",
			Filters: []runtime.FileFilter{
				{DisplayName: "Project Files (*.json)", Pattern: "*.json"},
			},
		})
		if err != nil || selected == "" {
			return "", err
		}
		targetPath = selected
	}

	// Automatic relative blueprint file copying
	var proj map[string]interface{}
	if err := json.Unmarshal([]byte(data), &proj); err == nil {
		if blueprintUrl, ok := proj["blueprintUrl"].(string); ok && blueprintUrl != "" {
			isAbs := filepath.IsAbs(blueprintUrl) || strings.HasPrefix(blueprintUrl, "/") || strings.Contains(blueprintUrl, ":")
			if isAbs && !strings.HasPrefix(blueprintUrl, "data:") {
				relName, err := a.CopyBlueprint(targetPath, blueprintUrl)
				if err == nil {
					proj["blueprintUrl"] = relName
					newData, err := json.MarshalIndent(proj, "", "  ")
					if err == nil {
						data = string(newData)
					}
				}
			}
		}
	}

	err := os.WriteFile(targetPath, []byte(data), 0644)
	if err != nil {
		return "", err
	}

	if err := a.AddRecentFile(targetPath); err != nil {
		log.Printf("Warning: failed to add project to recent files %s: %v", targetPath, err)
	}
	return targetPath, nil
}

// LoadProject reads project data from specified path or prompts dialog if path is empty
// Returns a JSON array/object: { "path": "...", "data": "..." }
func (a *App) LoadProject(path string) (map[string]string, error) {
	targetPath := path

	if targetPath == "" {
		// Native Open File Dialog
		selected, err := runtime.OpenFileDialog(a.ctx, runtime.OpenDialogOptions{
			Title: "Open Project",
			Filters: []runtime.FileFilter{
				{DisplayName: "Project Files (*.json)", Pattern: "*.json"},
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
		Title: "Select Speakers Library Folder",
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

	a.speakersDir = selected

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


// CopyBlueprint copies an image file to the project directory and returns the relative filename
func (a *App) CopyBlueprint(projectPath string, srcFullPath string) (string, error) {
	if projectPath == "" || srcFullPath == "" {
		return "", errors.New("invalid path arguments")
	}

	projectDir := filepath.Dir(projectPath)
	ext := filepath.Ext(srcFullPath)
	base := strings.TrimSuffix(filepath.Base(projectPath), filepath.Ext(projectPath))
	destFilename := base + "_blueprint" + ext
	destPath := filepath.Join(projectDir, destFilename)

	input, err := os.ReadFile(srcFullPath)
	if err != nil {
		return "", err
	}

	err = os.WriteFile(destPath, input, 0644)
	if err != nil {
		return "", err
	}

	return destFilename, nil
}

// LoadBlueprint reads blueprint image relative to projectPath or as absolute path directly
func (a *App) LoadBlueprint(projectPath string, relativePath string) (string, error) {
	if relativePath == "" {
		return "", errors.New("empty path")
	}

	var fullPath string
	isAbs := filepath.IsAbs(relativePath) || strings.HasPrefix(relativePath, "/") || strings.Contains(relativePath, ":")
	
	if isAbs {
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


