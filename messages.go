package main

// OS のダイアログに出す文。画面の文は frontend/src/utils/messages.js にある。
// エラー文はここに含めない(英語のまま返し、画面側で訳す。ログの文も変わらないようにするため)。
type dialogTexts struct {
	unsavedTitle   string
	unsavedMessage string
	saveProject    string
	openProject    string
	projectFiles   string
	selectSpeakers string
}

const defaultLang = "en"

var dialogMessages = map[string]dialogTexts{
	"en": {
		unsavedTitle:   "Unsaved changes",
		unsavedMessage: "You have unsaved changes. Close without saving?",
		saveProject:    "Save Project",
		openProject:    "Open Project",
		projectFiles:   "Project Files (*.json)",
		selectSpeakers: "Select Speakers Library Folder",
	},
	"ja": {
		unsavedTitle:   "保存していない変更",
		unsavedMessage: "保存していない変更があります。保存せずに閉じますか?",
		saveProject:    "プロジェクトの保存",
		openProject:    "プロジェクトを開く",
		projectFiles:   "プロジェクトファイル (*.json)",
		selectSpeakers: "スピーカーライブラリのフォルダを選択",
	},
}

// SetLanguage は、ダイアログの言語を画面から受け取る。seq は、後の通知ほど大きい番号(SetUnsaved と同じ理由)。
// 知らない言語は無視する。
func (a *App) SetLanguage(seq int64, lang string) {
	if _, ok := dialogMessages[lang]; !ok {
		return
	}
	a.langMu.Lock()
	defer a.langMu.Unlock()
	if seq > a.langSeq {
		a.langSeq, a.lang = seq, lang
	}
}

// texts は、今の言語の文を返す。画面からまだ通知が無ければ英語。
func (a *App) texts() dialogTexts {
	a.langMu.Lock()
	defer a.langMu.Unlock()
	if t, ok := dialogMessages[a.lang]; ok {
		return t
	}
	return dialogMessages[defaultLang]
}
