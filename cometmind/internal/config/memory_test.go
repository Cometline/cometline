package config

import "testing"

func TestMemorySettingsOpenAICompatibleUsesBaseURLAndKey(t *testing.T) {
	t.Setenv("OPENAI_API_KEY", "openai-key")

	cfg := &Config{
		BaseURL: "http://localhost:8080/v1",
		Memory: MemoryConfig{
			Enabled: true,
			Embedding: MemoryEmbeddingConfig{
				Provider: ProviderOpenAICompat,
				Model:    "text-embedding-3-small",
			},
		},
	}
	s := cfg.MemorySettings()
	if s.Embedding.BaseURL != "http://localhost:8080/v1" {
		t.Fatalf("base URL = %q", s.Embedding.BaseURL)
	}
	if s.Embedding.APIKey != "openai-key" {
		t.Fatalf("api key = %q", s.Embedding.APIKey)
	}
}

func TestMemorySettingsFromProviderID(t *testing.T) {
	cfg := &Config{
		BaseURL: "http://localhost:8080/v1",
		Providers: []ProviderEntry{
			{
				ID:     ProviderOpenAI,
				Method: ProviderOpenAI,
				APIKey: "provider-key",
				Model:  "gpt-4o",
			},
		},
		Memory: MemoryConfig{
			Enabled: true,
			Embedding: MemoryEmbeddingConfig{
				ProviderID: ProviderOpenAI,
				Model:      "text-embedding-3-small",
			},
		},
	}
	s := cfg.MemorySettings()
	if s.Embedding.Provider != ProviderOpenAI {
		t.Fatalf("provider = %q", s.Embedding.Provider)
	}
	if s.Embedding.Model != "text-embedding-3-small" {
		t.Fatalf("model = %q", s.Embedding.Model)
	}
	if s.Embedding.APIKey != "provider-key" {
		t.Fatalf("api key = %q", s.Embedding.APIKey)
	}
}

func TestMemorySettingsEmptyWithoutEmbeddingModel(t *testing.T) {
	cfg := &Config{
		Memory: MemoryConfig{Enabled: true},
	}
	s := cfg.MemorySettings()
	if s.Embedding.Model != "" {
		t.Fatalf("expected empty embedding, got model %q", s.Embedding.Model)
	}
}

func TestMemorySettingsAllowsZeroSimilarityThreshold(t *testing.T) {
	cfg := &Config{
		Memory: MemoryConfig{
			Enabled:             true,
			MaxRetrieved:        5,
			TaskOutcomeLimit:    4,
			SimilarityThreshold: 0,
		},
	}
	s := cfg.MemorySettings()
	if s.TaskOutcomeLimit != 4 {
		t.Fatalf("TaskOutcomeLimit = %d, want 4", s.TaskOutcomeLimit)
	}
	if s.SimilarityThreshold != 0 {
		t.Fatalf("SimilarityThreshold = %v, want 0", s.SimilarityThreshold)
	}
}

func TestMemorySettingsOpenAICompatibleExplicitOverrides(t *testing.T) {
	t.Setenv("OPENAI_API_KEY", "env-key")

	cfg := &Config{
		BaseURL: "http://ignored/v1",
		Memory: MemoryConfig{
			Enabled: true,
			Embedding: MemoryEmbeddingConfig{
				Provider: ProviderOpenAICompat,
				Model:    "custom-embed",
				BaseURL:  "http://custom/v1",
				APIKey:   "explicit-key",
			},
		},
	}
	s := cfg.MemorySettings()
	if s.Embedding.BaseURL != "http://custom/v1" {
		t.Fatalf("base URL = %q", s.Embedding.BaseURL)
	}
	if s.Embedding.APIKey != "explicit-key" {
		t.Fatalf("api key = %q", s.Embedding.APIKey)
	}
}

func TestStoredEmbeddingKey(t *testing.T) {
	c := &Config{Providers: []ProviderEntry{
		{ID: "good", Method: ProviderOpenAICompat, BaseURL: "https://good/v1", APIKey: "k-good"},
		{ID: "claude", Method: ProviderAnthropic, BaseURL: "https://claude", APIKey: "k-claude"},
		{ID: "sub", Method: ProviderCodex, BaseURL: "https://sub", APIKey: "k-sub"},
	}}
	c.Memory.Embedding = MemoryEmbeddingConfig{Provider: "openai", Model: "embed", BaseURL: "https://saved", APIKey: "k-saved"}
	for _, tc := range []struct {
		emb      MemoryEmbeddingConfig
		redacted bool
		want     string
	}{
		{MemoryEmbeddingConfig{ProviderID: "good", Model: "embed", BaseURL: "https://good/v1/"}, true, "k-good"},
		{MemoryEmbeddingConfig{ProviderID: "good", Model: "embed"}, true, "k-good"},
		{MemoryEmbeddingConfig{ProviderID: "good", Model: "embed", BaseURL: "https://good/v1"}, false, ""},
		{MemoryEmbeddingConfig{ProviderID: "good", Model: "embed", BaseURL: "https://evil"}, true, ""},
		{MemoryEmbeddingConfig{ProviderID: "claude", Model: "embed", BaseURL: "https://claude"}, true, ""},
		{MemoryEmbeddingConfig{ProviderID: "sub", Model: "embed"}, true, ""},
		{MemoryEmbeddingConfig{Provider: "openai", Model: "embed", BaseURL: "https://saved"}, true, "k-saved"},
		{MemoryEmbeddingConfig{ProviderID: "__saved__", Provider: "openai", Model: "embed", BaseURL: "https://saved"}, true, "k-saved"},
		{MemoryEmbeddingConfig{Provider: "openai", Model: "embed", BaseURL: "https://evil"}, true, ""},
		{MemoryEmbeddingConfig{ProviderID: "other", Model: "embed", BaseURL: "https://saved"}, true, ""},
	} {
		if got := c.StoredEmbeddingKey(tc.emb, tc.redacted); got != tc.want {
			t.Errorf("%+v redacted=%v = %q, want %q", tc.emb, tc.redacted, got, tc.want)
		}
	}
}
