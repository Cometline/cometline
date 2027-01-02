// Package clientauth holds the credential that trusted clients of the local
// API present. The token lives in memory, or in a file under the private
// directory that agent tools cannot read.
package clientauth

import (
	"bufio"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"unicode"

	"github.com/Cometline/cometline/cometmind/internal/paths"
)

const (
	minLength = 32
	maxLength = 512
)

// ErrNoToken means no headless serve has created a token file.
var ErrNoToken = errors.New("no client token file; start `cometmind serve`, or use the token its launcher supplied")

// Token is a client credential. Formatting it never reveals the value.
type Token struct {
	value  string
	digest [sha256.Size]byte
}

func (Token) String() string   { return "[client token]" }
func (Token) GoString() string { return "[client token]" }

// Parse validates a token.
func Parse(value string) (Token, error) {
	value = strings.TrimSpace(value)
	if len(value) < minLength || len(value) > maxLength {
		return Token{}, fmt.Errorf("client token must be %d to %d characters", minLength, maxLength)
	}
	if strings.ContainsFunc(value, func(r rune) bool { return r > unicode.MaxASCII || !unicode.IsPrint(r) || r == ' ' }) {
		return Token{}, errors.New("client token must be printable ASCII without spaces")
	}
	return Token{value: value, digest: sha256.Sum256([]byte(value))}, nil
}

// Read takes one line from r.
func Read(r io.Reader) (Token, error) {
	line, err := bufio.NewReader(io.LimitReader(r, maxLength+2)).ReadString('\n')
	if err != nil && !errors.Is(err, io.EOF) {
		return Token{}, fmt.Errorf("read client token: %w", err)
	}
	return Parse(line)
}

// Matches compares in constant time. Hashing first hides the length.
func (t Token) Matches(candidate string) bool {
	got := sha256.Sum256([]byte(candidate))
	return subtle.ConstantTimeCompare(got[:], t.digest[:]) == 1 && t.value != ""
}

// Reveal returns the raw value, for handing it to a trusted party.
func (t Token) Reveal() string { return t.value }

func generate() Token {
	raw := make([]byte, 32)
	_, _ = rand.Read(raw)
	t, _ := Parse(hex.EncodeToString(raw))
	return t
}

func filePath() (string, error) {
	dir, err := paths.PrivateDir()
	if err != nil {
		return "", fmt.Errorf("client token dir: %w", err)
	}
	return filepath.Join(dir, "client-token"), nil
}

// Load returns the stored token.
func Load() (Token, error) {
	path, err := filePath()
	if err != nil {
		return Token{}, err
	}
	raw, err := os.ReadFile(path)
	if errors.Is(err, fs.ErrNotExist) {
		return Token{}, ErrNoToken
	}
	if err != nil {
		return Token{}, fmt.Errorf("read client token: %w", err)
	}
	return Parse(string(raw))
}

// LoadOrCreate returns the stored token, creating one on first use.
func LoadOrCreate() (Token, error) {
	t, err := Load()
	if !errors.Is(err, ErrNoToken) {
		return t, err
	}
	return Rotate()
}

// Rotate replaces the stored token.
func Rotate() (Token, error) {
	path, err := filePath()
	if err != nil {
		return Token{}, err
	}
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return Token{}, fmt.Errorf("create client token dir: %w", err)
	}
	if err := os.Chmod(dir, 0o700); err != nil {
		return Token{}, fmt.Errorf("protect client token dir: %w", err)
	}
	tmp, err := os.CreateTemp(dir, ".token-*")
	if err != nil {
		return Token{}, fmt.Errorf("write client token: %w", err)
	}
	defer os.Remove(tmp.Name())
	t := generate()
	_, err = tmp.WriteString(t.value + "\n")
	if closeErr := tmp.Close(); err == nil {
		err = closeErr
	}
	if err == nil {
		err = os.Rename(tmp.Name(), path)
	}
	if err != nil {
		return Token{}, fmt.Errorf("write client token: %w", err)
	}
	return t, nil
}
