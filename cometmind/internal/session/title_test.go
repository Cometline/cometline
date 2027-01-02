package session

import (
	"strings"
	"testing"
)

func TestTitleFromText(t *testing.T) {
	t.Parallel()
	ascii := strings.Repeat("a", 80)
	wide := strings.Repeat("界", 80)
	for _, tc := range []struct{ name, in, want string }{
		{"blank", "  \n", ""},
		{"trimmed", "  hello \n", "hello"},
		{"at limit", ascii, ascii},
		{"over limit", ascii + "b", ascii + "…"},
		{"multibyte at limit", wide, wide},
		{"multibyte over limit", wide + "外", wide + "…"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if got := TitleFromText(tc.in); got != tc.want {
				t.Fatalf("TitleFromText() = %q, want %q", got, tc.want)
			}
		})
	}
}
