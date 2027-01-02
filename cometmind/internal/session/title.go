package session

import "strings"

const maxTitleRunes = 80

// TitleFromText derives a provisional session title from message text. It
// trims surrounding space and caps the result at 80 characters, adding an
// ellipsis when text was cut. Blank text yields "".
func TitleFromText(text string) string {
	title := strings.TrimSpace(text)
	count := 0
	for i := range title {
		if count == maxTitleRunes {
			return title[:i] + "…"
		}
		count++
	}
	return title
}
