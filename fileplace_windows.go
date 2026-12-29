//go:build windows

package main

import "syscall"

// moveNoReplace は src を dst へ移動する。dst が既にある場合は上書きせずエラー(fs.ErrExist)を返す。
// os.Rename は Windows でも上書きするため、置き換えの指定を付けない MoveFileW を使う。
func moveNoReplace(src, dst string) error {
	from, err := syscall.UTF16PtrFromString(src)
	if err != nil {
		return err
	}
	to, err := syscall.UTF16PtrFromString(dst)
	if err != nil {
		return err
	}
	return syscall.MoveFile(from, to)
}
