package spaces

import (
	"context"
	"encoding/json"
	"errors"
	"regexp"
	"strings"
	"unicode/utf8"

	"github.com/Cometline/cometline/cometmind/internal/session"
)

type Reader interface {
	session.MessageRowsReader
	GetSession(context.Context, string) (session.Session, error)
	ListSessionsInSpace(context.Context, string, string) ([]session.Session, error)
}

type Hit struct {
	SessionID string `json:"session_id"`
	Title     string `json:"title"`
	Excerpt   string `json:"excerpt"`
}

type MessageHit struct {
	SessionID string `json:"session_id"`
	Title     string `json:"title"`
	Offset    int    `json:"offset"`
	Role      string `json:"role"`
	Excerpt   string `json:"excerpt"`
}

type Message struct {
	Role      string `json:"role"`
	Text      string `json:"text"`
	Truncated bool   `json:"truncated,omitempty"`
}

type Page struct {
	SessionID string    `json:"session_id"`
	Title     string    `json:"title"`
	Messages  []Message `json:"messages"`
	Total     int       `json:"total"`
	Offset    int       `json:"offset"`
	Limit     int       `json:"limit"`
	HasMore   bool      `json:"has_more"`
}

const (
	defaultReadLimit = 40
	maxGrepHits      = 20
	pageJSONBudget   = session.MaxToolResultPromptRunes
)

var ErrSpaceMismatch = errors.New("session does not belong to this space")

// Persona resolves chats created before persona stamps were introduced.
func Persona(sess session.Session) string {
	if sess.PersonaID == "" {
		return "minako"
	}
	return sess.PersonaID
}

func IsChat(sess session.Session) bool {
	return sess.ParentSessionID == "" && sess.Origin != "autonomy" && sess.Origin != "inbox"
}

// Search uses the caller's persisted persona when available. The desktop can
// also search a selected persona before opening a chat.
func Search(ctx context.Context, store Reader, fromID, personaID, query string) ([]Hit, error) {
	if fromID != "" {
		from, err := store.GetSession(ctx, fromID)
		if err != nil {
			return nil, err
		}
		if personaID != "" && personaID != Persona(from) {
			return nil, ErrSpaceMismatch
		}
		personaID = Persona(from)
	}
	sessions, err := store.ListSessionsInSpace(ctx, "", personaID)
	if err != nil {
		return nil, err
	}
	needle := strings.ToLower(query)
	hits := make([]Hit, 0)
	for _, sess := range sessions {
		if sess.ID == fromID || !IsChat(sess) || Persona(sess) != personaID {
			continue
		}
		excerpt := matchExcerpt(sess.Title, needle)
		if excerpt == "" {
			rows, err := store.ListMessageRows(ctx, sess.ID)
			if err != nil {
				return nil, err
			}
			for _, row := range rows {
				if row.Role != "user" && row.Role != "assistant" {
					continue
				}
				excerpt = matchExcerpt(session.DisplayTextFromStoredContent(row.Content), needle)
				if excerpt != "" {
					break
				}
			}
		}
		if excerpt != "" {
			hits = append(hits, Hit{SessionID: sess.ID, Title: sess.Title, Excerpt: excerpt})
		}
	}
	return hits, nil
}

func matchExcerpt(text, needle string) string {
	lower := strings.ToLower(text)
	i := strings.Index(lower, needle)
	if i < 0 {
		return ""
	}
	const padding = 100
	start := utf8.RuneCountInString(lower[:i])
	end := start + utf8.RuneCountInString(needle)
	runes := []rune(text)
	return string(runes[max(0, start-padding):min(len(runes), end+padding)])
}

func visibleMessages(ctx context.Context, store Reader, fromID, targetID string) (session.Session, []Message, error) {
	from, err := store.GetSession(ctx, fromID)
	if err != nil {
		return session.Session{}, nil, err
	}
	target, err := store.GetSession(ctx, targetID)
	if err != nil {
		return session.Session{}, nil, err
	}
	if !IsChat(target) || Persona(target) != Persona(from) || target.ID == from.ID {
		return session.Session{}, nil, session.ErrSessionNotFound
	}
	rows, err := store.ListMessageRows(ctx, target.ID)
	if err != nil {
		return session.Session{}, nil, err
	}
	messages := make([]Message, 0, len(rows))
	for _, row := range rows {
		if row.Role != "user" && row.Role != "assistant" {
			continue
		}
		if text := session.DisplayTextFromStoredContent(row.Content); text != "" {
			messages = append(messages, Message{Role: row.Role, Text: text})
		}
	}
	return target, messages, nil
}

// Read exposes visible chat text only, never tool results, reasoning, or media.
func Read(ctx context.Context, store Reader, fromID, targetID string) ([]Message, error) {
	_, messages, err := visibleMessages(ctx, store, fromID, targetID)
	return messages, err
}

// ReadPage returns one window of visible chat text. offset is 1-based. A
// missing offset reads the latest window that fits the prompt budget.
func ReadPage(ctx context.Context, store Reader, fromID, targetID string, offset, limit int) (Page, error) {
	target, messages, err := visibleMessages(ctx, store, fromID, targetID)
	if err != nil {
		return Page{}, err
	}
	if limit <= 0 {
		limit = defaultReadLimit
	}
	total := len(messages)
	if offset <= 0 {
		offset = latestOffset(target.ID, target.Title, messages, limit)
	}
	if offset < 1 {
		offset = 1
	}
	page := Page{
		SessionID: target.ID,
		Title:     target.Title,
		Total:     total,
		Offset:    offset,
		Limit:     limit,
		Messages:  []Message{},
	}
	if total == 0 || offset > total {
		return page, nil
	}
	end := min(total, offset-1+limit)
	window := append([]Message(nil), messages[offset-1:end]...)
	page.Messages = fitPage(page, window)
	last := offset - 1 + len(page.Messages)
	page.HasMore = offset > 1 || last < total
	if len(page.Messages) == 1 && page.Messages[0].Truncated {
		page.HasMore = true
	}
	return page, nil
}

func latestOffset(sessionID, title string, messages []Message, limit int) int {
	total := len(messages)
	if total == 0 {
		return 1
	}
	start := total
	for start > 1 && total-start+1 < limit {
		page := Page{SessionID: sessionID, Title: title, Total: total, Offset: start - 1, Limit: limit}
		fitted := fitPage(page, messages[start-2:])
		if len(fitted) != total-start+2 {
			break
		}
		start--
	}
	return start
}

func pageWith(page Page, messages []Message) Page {
	page.Messages = messages
	return page
}

func fitPage(page Page, window []Message) []Message {
	out := make([]Message, 0, len(window))
	for _, msg := range window {
		candidate := append(append([]Message(nil), out...), msg)
		if pageRunes(pageWith(page, candidate)) <= pageJSONBudget {
			out = candidate
			continue
		}
		if len(out) > 0 {
			break
		}
		out = append(out, truncateMessage(page, msg))
		break
	}
	return out
}

func truncateMessage(page Page, msg Message) Message {
	runes := []rune(msg.Text)
	lo, hi := 0, len(runes)
	best := Message{Role: msg.Role, Text: "", Truncated: true}
	for lo <= hi {
		mid := (lo + hi) / 2
		trial := Message{Role: msg.Role, Text: string(runes[:mid]), Truncated: true}
		if pageRunes(pageWith(page, []Message{trial})) <= pageJSONBudget {
			best = trial
			lo = mid + 1
			continue
		}
		hi = mid - 1
	}
	return best
}

func pageRunes(page Page) int {
	raw, err := json.Marshal(page)
	if err != nil {
		return pageJSONBudget + 1
	}
	return utf8.RuneCount(raw)
}

// GrepSession searches visible text in one chat and returns 1-based offsets
// that read_space_session can open.
func GrepSession(ctx context.Context, store Reader, fromID, targetID, pattern string, literal bool) ([]MessageHit, error) {
	target, messages, err := visibleMessages(ctx, store, fromID, targetID)
	if err != nil {
		return nil, err
	}
	match, err := compileGrep(pattern, literal)
	if err != nil {
		return nil, err
	}
	hits := make([]MessageHit, 0)
	for i, msg := range messages {
		loc, width := match(msg.Text)
		if loc < 0 {
			continue
		}
		hits = append(hits, MessageHit{
			SessionID: target.ID,
			Title:     target.Title,
			Offset:    i + 1,
			Role:      msg.Role,
			Excerpt:   excerptAround(msg.Text, loc, width),
		})
		if len(hits) == maxGrepHits {
			break
		}
	}
	return hits, nil
}

func compileGrep(pattern string, literal bool) (func(string) (int, int), error) {
	if literal {
		needle := pattern
		width := utf8.RuneCountInString(needle)
		return func(text string) (int, int) {
			i := strings.Index(text, needle)
			return i, width
		}, nil
	}
	re, err := regexp.Compile(pattern)
	if err != nil {
		return nil, err
	}
	return func(text string) (int, int) {
		loc := re.FindStringIndex(text)
		if loc == nil {
			return -1, 0
		}
		return loc[0], utf8.RuneCountInString(text[loc[0]:loc[1]])
	}, nil
}

func excerptAround(text string, byteIndex, width int) string {
	const padding = 100
	start := utf8.RuneCountInString(text[:byteIndex])
	runes := []rune(text)
	return string(runes[max(0, start-padding):min(len(runes), start+width+padding)])
}
