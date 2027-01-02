package paths

import (
	"os"
	"path/filepath"
	"strings"
)

// CredentialFiles lists the subscription sessions comet-sdk keeps. It must
// match codex.AuthPath and xai.AuthPath. Agent tools may not touch them;
// delegated coding harnesses run unguarded and still can.
func CredentialFiles() []string {
	home, _ := Home()
	var out []string
	for _, c := range [][2]string{{"CODEX_HOME", ".codex"}, {"XAI_HOME", filepath.Join(".cometmind", "xai")}} {
		dir := strings.TrimSpace(os.Getenv(c[0]))
		if dir == "" {
			if home == "" {
				continue
			}
			dir = filepath.Join(home, c[1])
		}
		if abs, err := filepath.Abs(filepath.Join(dir, "auth.json")); err == nil {
			out = append(out, abs)
		}
	}
	return out
}

// ExistingCredentialFiles lists the credential files present on disk.
func ExistingCredentialFiles() []string {
	var out []string
	for _, f := range CredentialFiles() {
		if _, err := os.Stat(f); err == nil {
			out = append(out, f)
		}
	}
	return out
}

// IsCredentialFile reports whether abs names a subscription session file.
func IsCredentialFile(abs string) bool {
	if abs == "" {
		return false
	}
	files := CredentialFiles()
	// Most paths differ in name, so skip the costly checks for them.
	named := strings.EqualFold(filepath.Base(abs), "auth.json")
	var st os.FileInfo
	for _, f := range files {
		if named && insideFold(f, abs) {
			return true
		}
		info, err := os.Stat(f)
		if err != nil {
			continue
		}
		if st == nil {
			if st, err = os.Stat(abs); err != nil {
				if named {
					continue
				}
				return false
			}
		}
		if os.SameFile(st, info) {
			return true
		}
	}
	return false
}

func isCredential(st os.FileInfo) bool {
	if !st.Mode().IsRegular() {
		return false
	}
	for _, f := range CredentialFiles() {
		if info, err := os.Stat(f); err == nil && os.SameFile(st, info) {
			return true
		}
	}
	return false
}

// IsSecretPath reports whether agent tools and clients may neither read nor
// write abs.
func IsSecretPath(abs string) bool { return InPrivateDir(abs) || IsCredentialFile(abs) }

// HasSecrets reports whether any secret file exists on disk.
func HasSecrets() bool { return HasPrivateDir() || len(ExistingCredentialFiles()) > 0 }
