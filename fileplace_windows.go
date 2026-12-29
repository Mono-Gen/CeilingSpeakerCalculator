//go:build windows

package main

import (
	"fmt"
	"os"
	"syscall"
	"unsafe"
)

var procReplaceFileW = syscall.NewLazyDLL("kernel32.dll").NewProc("ReplaceFileW")

// ReplaceFileW が返すエラー番号(WinError.h)
const (
	errInvalidFunction       = syscall.Errno(1)
	errNotSupported          = syscall.Errno(50)
	errInvalidParameter      = syscall.Errno(87)
	errUnableToMoveReplacing = syscall.Errno(1177) // ERROR_UNABLE_TO_MOVE_REPLACEMENT_2
)

// replaceFile は dst を src の内容で置き換える。dst が無ければ移動する。
// os.Rename だと、dst に個別に付けたアクセス制限(ACL)が src のものに置き換わって外れるため、
// 元のファイルの ACL や属性を引き継ぐ ReplaceFileW を使う。
func replaceFile(src, dst string) error {
	if _, err := os.Lstat(dst); os.IsNotExist(err) {
		return os.Rename(src, dst)
	}
	from, err := syscall.UTF16PtrFromString(src)
	if err != nil {
		return err
	}
	to, err := syscall.UTF16PtrFromString(dst)
	if err != nil {
		return err
	}
	// 控えの名前を渡しておくと、途中で失敗しても元の内容が必ずどちらかの名前で残る(渡さないと消えることがある)
	backup := src + ".bak"
	bak, err := syscall.UTF16PtrFromString(backup)
	if err != nil {
		return err
	}
	ok, _, callErr := procReplaceFileW.Call(uintptr(unsafe.Pointer(to)), uintptr(unsafe.Pointer(from)), uintptr(unsafe.Pointer(bak)), 0, 0, 0)
	if ok != 0 {
		os.Remove(backup)
		return nil
	}
	switch callErr {
	case errUnableToMoveReplacing:
		// 元のファイルは控えの名前になっている。元の名前へ戻してから、失敗として返す
		if err := moveNoReplace(backup, dst); err != nil {
			return fmt.Errorf("the previous version was kept in %s: %w", backup, err)
		}
	case syscall.ERROR_FILE_NOT_FOUND:
		// 確認した後に dst が消えた。移動すれば完了する
		return os.Rename(src, dst)
	case errInvalidFunction, errNotSupported, errInvalidParameter:
		// ACL の無いファイルシステム(exFAT や一部のネットワーク共有)は、この操作に対応していないことがある
		return os.Rename(src, dst)
	}
	return &os.LinkError{Op: "replace", Old: src, New: dst, Err: callErr}
}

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
