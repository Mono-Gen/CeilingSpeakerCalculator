//go:build !windows

package main

import (
	"errors"
	"io/fs"
	"os"
)

// moveNoReplace は src を dst へ移動する。dst が既にある場合は上書きせずエラー(fs.ErrExist)を返す。
// rename は上書きするため、既にあれば失敗するハードリンクを使う。
func moveNoReplace(src, dst string) error {
	err := os.Link(src, dst)
	if err == nil {
		return os.Remove(src)
	}
	if errors.Is(err, fs.ErrExist) {
		return err
	}
	// ハードリンクを使えないファイルシステム(exFAT など)では、排他作成でコピーする
	data, readErr := os.ReadFile(src)
	if readErr != nil {
		return readErr
	}
	created, err := createExclusive(dst, data)
	if err != nil {
		return err
	}
	if !created {
		return fs.ErrExist
	}
	return os.Remove(src)
}

// replaceFile は dst を src の内容で置き換える。アクセス権は、呼び出し側が src に付けておく。
func replaceFile(src, dst string) error {
	return os.Rename(src, dst)
}
