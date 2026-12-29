//go:build windows

package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func fileACL(t *testing.T, path string) string {
	t.Helper()
	out, err := exec.Command("icacls", path).CombinedOutput()
	if err != nil {
		t.Fatalf("icacls: %v: %s", err, out)
	}
	return strings.ReplaceAll(string(out), path, "")
}

// ファイルに個別に付けたアクセス制限が、上書き保存の後も同じであること
func TestWriteFileAtomicKeepsACL(t *testing.T) {
	path := filepath.Join(t.TempDir(), "p.json")
	if err := os.WriteFile(path, []byte("old"), 0644); err != nil {
		t.Fatal(err)
	}
	// 親からの継承を切り、所有者だけに許可する
	if out, err := exec.Command("icacls", path, "/inheritance:r", "/grant:r", os.Getenv("USERNAME")+":F").CombinedOutput(); err != nil {
		t.Skipf("cannot set an ACL here: %v: %s", err, out)
	}
	before := fileACL(t, path)
	if err := writeFileAtomic(path, []byte("new"), 0644); err != nil {
		t.Fatal(err)
	}
	if b, _ := os.ReadFile(path); string(b) != "new" {
		t.Errorf("content = %q", b)
	}
	if after := fileACL(t, path); after != before {
		t.Errorf("ACL changed\nbefore: %s\nafter: %s", before, after)
	}
	if entries, _ := os.ReadDir(filepath.Dir(path)); len(entries) != 1 {
		t.Errorf("temp files left behind: %v", entries)
	}
}

// ほかのアプリが掴んでいて置き換えられないときは、エラーを返し、元の内容を残すこと
func TestWriteFileAtomicKeepsOriginalWhenLocked(t *testing.T) {
	path := filepath.Join(t.TempDir(), "p.json")
	if err := os.WriteFile(path, []byte("old"), 0644); err != nil {
		t.Fatal(err)
	}
	f, err := os.Open(path) // Go の Open は削除の共有を許可しないため、置き換えを妨げる
	if err != nil {
		t.Fatal(err)
	}
	err = writeFileAtomic(path, []byte("new"), 0644)
	f.Close()
	if err == nil {
		t.Skip("this system allows replacing an open file")
	}
	if b, _ := os.ReadFile(path); string(b) != "old" {
		t.Errorf("original content was lost: %q", b)
	}
	if entries, _ := os.ReadDir(filepath.Dir(path)); len(entries) != 1 {
		t.Errorf("temp files left behind: %v", entries)
	}
}
