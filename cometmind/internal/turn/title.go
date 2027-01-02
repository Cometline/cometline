package turn

import (
	"context"
	"fmt"
	"strings"
	"time"

	cometsdk "github.com/Cometline/cometline/comet-sdk"
	"github.com/Cometline/cometline/comet-sdk/llm"
	"github.com/Cometline/cometline/cometmind/internal/config"
	"github.com/Cometline/cometline/cometmind/internal/logging"
	"github.com/Cometline/cometline/cometmind/internal/provider"
	"github.com/Cometline/cometline/cometmind/internal/session"
	"go.uber.org/zap"
)

const titleSystemPrompt = "You generate short, descriptive titles for chat conversations. " +
	"Reply with only the title: 3 to 6 words, no quotes, no trailing punctuation, no markdown."

const titleLLMTimeout = 20 * time.Second

// title sets the session title from its first user message. It writes a plain
// title at once so the sidebar never shows an empty one. For chat turns a
// model then refines it in the background; the frontend picks that up when it
// refreshes session metadata after the turn.
func (s *Service) title(ctx context.Context, sess session.Session, kind Kind, msg Message, display string) {
	if !kind.interactive() || strings.TrimSpace(sess.Title) != "" {
		return
	}
	text := strings.TrimSpace(msg.Title)
	if text == "" {
		text = strings.TrimSpace(session.TitleTextFromContent(msg.blocks(), display))
	}
	fallback := session.TitleFromText(text)
	if fallback == "" {
		fallback = "Image"
	}
	if err := s.sessions.SetTitleIfEmpty(ctx, sess.ID, fallback); err != nil {
		logging.L().Warn("title.fallback_failed", zap.String("session", sess.ID), zap.Error(err))
		return
	}
	if kind != Chat || text == "" || s.titler == nil {
		return
	}
	go s.refineTitle(context.WithoutCancel(ctx), text, sess.ID)
}

func (s *Service) refineTitle(ctx context.Context, message, sessionID string) {
	ctx, cancel := context.WithTimeout(ctx, titleLLMTimeout)
	defer cancel()

	title, err := s.titler(ctx, message)
	if err != nil {
		logging.L().Warn("title.generate_failed", zap.String("session", sessionID), zap.Error(err))
		return
	}
	title = sanitizeTitle(title)
	if title == "" {
		return
	}
	if err := s.sessions.UpdateTitle(ctx, sessionID, title); err != nil {
		logging.L().Warn("title.update_failed", zap.String("session", sessionID), zap.Error(err))
		return
	}
	logging.L().Info("title.generated", zap.String("session", sessionID), zap.String("title", title))
}

// modelTitler asks a model for a concise title. It uses the configured title
// provider and model when set, falling back to the default pair otherwise.
func modelTitler(cfg *config.Config) func(context.Context, string) (string, error) {
	return func(ctx context.Context, message string) (string, error) {
		providerID, model := cfg.ResolveRoleLLM(cfg.TitleProvider, cfg.TitleModel)
		if providerID == "" || model == "" {
			return "", fmt.Errorf("title generation requires a Default model or a pinned title model")
		}
		p, err := provider.NewForModel(cfg, providerID, model)
		if err != nil {
			return "", err
		}
		if len(message) > 2000 {
			message = message[:2000]
		}
		req := &cometsdk.Request{
			Model:     model,
			MaxTokens: 32,
			System:    titleSystemPrompt,
			Messages: []cometsdk.Message{{
				Role: cometsdk.RoleUser,
				Content: []cometsdk.Block{cometsdk.TextBlock{
					Text: "Write a title for a conversation that starts with this message:\n\n" + message,
				}},
			}},
		}
		result, err := llm.GenerateText(ctx, p, req)
		if err != nil {
			return "", err
		}
		return result.Text, nil
	}
}

// sanitizeTitle strips wrapping quotes and whitespace and enforces the length cap.
func sanitizeTitle(title string) string {
	title = strings.TrimSpace(title)
	// Models sometimes wrap titles in quotes despite instructions.
	title = strings.Trim(title, "\"'`")
	title = strings.TrimSpace(title)
	// Collapse to the first line in case the model adds explanation.
	if idx := strings.IndexAny(title, "\r\n"); idx >= 0 {
		title = strings.TrimSpace(title[:idx])
	}
	return session.TitleFromText(title)
}
