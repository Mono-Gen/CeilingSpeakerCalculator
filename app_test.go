package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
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
	savedPath, err := app.SaveProject(projFilePath, string(projJSON))
	if err != nil {
		t.Fatalf("SaveProject failed: %v", err)
	}

	if savedPath != projFilePath {
		t.Errorf("expected saved path to be %s, got %s", projFilePath, savedPath)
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
