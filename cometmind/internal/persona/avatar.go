package persona

import (
	"encoding/base64"
	"regexp"
	"slices"
	"strings"
	"unicode"
	"unicode/utf16"
)

// The face vocabulary mirrors cometline/src/lib/personas/face-token.ts, which
// draws these faces. testdata/avatar-tokens.json keeps the two in step (see roster.test.ts).
var (
	seededShapes = []string{"circle", "pebble", "squircle", "capsule", "triangle", "hexagon", "cloud", "droplet", "square", "diamond", "pentagon", "ghost", "jellyfish", "octopus"}
	faceShapes   = append(slices.Clone(seededShapes), "minako", "souma")
	faceColors   = []string{"slate", "ocean", "iris", "berry", "amber", "pine", "sand", "cobalt", "orb"}
	expressions  = []string{"calm", "happy", "wink", "keen", "focus", "wow", "doze", "curious", "thinking", "swirl", "wide", "writing", "link", "listen"}
)

const (
	defaultExpression = "curious"
	defaultColor      = "slate"
)

func utf16Len(s string) int { return len(utf16.Encode([]rune(s))) }

// hashSeed is FNV-1a over UTF-16 code units, as the renderer computes it.
func hashSeed(seed string) uint32 {
	hash := uint32(2166136261)
	for _, unit := range utf16.Encode([]rune(seed)) {
		hash ^= uint32(unit)
		hash *= 16777619
	}
	return hash
}

func defaultFaceShape(seed string) string {
	if seed == "" {
		return seededShapes[0]
	}
	return seededShapes[hashSeed(seed)%uint32(len(seededShapes))]
}

func expressionID(id string) string {
	if id == "curio" {
		return "curious"
	}
	if slices.Contains(expressions, id) {
		return id
	}
	return ""
}

// sanitizeAvatarToken returns the canonical token, or "" when raw is not one.
func sanitizeAvatarToken(raw string) string {
	value := strings.TrimSpace(raw)
	face := strings.HasPrefix(value, "f:")
	limit := 16
	if face {
		limit = 40
	}
	if value == "" || utf16Len(value) > limit {
		return ""
	}
	if strings.ContainsFunc(value, func(r rune) bool { return r == '/' || r == '\\' || unicode.IsControl(r) }) {
		return ""
	}
	if !face {
		return value
	}
	parts := strings.Split(value, ":")
	if len(parts) > 4 {
		return ""
	}
	shape, second, third := parts[1], "", ""
	if len(parts) > 2 {
		second = parts[2]
	}
	if len(parts) == 4 {
		third = parts[3]
		if !slices.Contains(faceColors, third) {
			return ""
		}
	}
	if !slices.Contains(faceShapes, shape) {
		return ""
	}
	if len(parts) == 3 && second != defaultColor && slices.Contains(faceColors, second) {
		return value
	}
	expression := expressionID(second)
	if expression == "" {
		return ""
	}
	if expression == "calm" {
		expression = defaultExpression
	}
	token := "f:" + shape + ":" + expression
	if third != "" && third != defaultColor {
		token += ":" + third
	}
	return token
}

// validAvatarToken accepts an empty token and any token that sanitizes.
func validAvatarToken(raw string) bool {
	return strings.TrimSpace(raw) == "" || sanitizeAvatarToken(raw) != ""
}

var avatarDataURL = regexp.MustCompile(`^data:(image/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$`)

var (
	errAvatarType = invalid("Avatar image must be PNG, JPEG, or WebP.")
	errAvatarSize = invalid("Avatar image exceeds 20 MB limit")
)

func decodeAvatar(dataURL string) (Avatar, error) {
	match := avatarDataURL.FindStringSubmatch(dataURL)
	if match == nil {
		return Avatar{}, errAvatarType
	}
	encoded := match[2]
	if len(encoded) > base64.StdEncoding.EncodedLen(MaxAvatarBytes) {
		return Avatar{}, errAvatarSize
	}
	data, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil || len(data) == 0 {
		return Avatar{}, errAvatarType
	}
	if len(data) > MaxAvatarBytes {
		return Avatar{}, errAvatarSize
	}
	if base64.StdEncoding.EncodeToString(data) != encoded {
		return Avatar{}, errAvatarType
	}
	return newAvatar(match[1], data), nil
}

func newAvatar(mediaType string, data []byte) Avatar {
	return Avatar{MediaType: mediaType, Revision: hashText(string(data))[:16], Data: data}
}

// DataURL encodes the image for clients.
func (a Avatar) DataURL() string {
	return "data:" + a.MediaType + ";base64," + base64.StdEncoding.EncodeToString(a.Data)
}
