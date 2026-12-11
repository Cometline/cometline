package interact

import (
	"fmt"
	"sync"
)

var errNoStore = fmt.Errorf("todo store is not configured")

// TodoStore keeps the latest todo list per session.
type TodoStore struct {
	mu    sync.Mutex
	items map[string][]Todo
}

// NewTodoStore returns an empty store.
func NewTodoStore() *TodoStore {
	return &TodoStore{items: map[string][]Todo{}}
}

// Update replaces or merges the session list and returns the full list.
func (s *TodoStore) Update(sessionID string, patch []Todo, merge bool) ([]Todo, error) {
	if s == nil {
		return nil, errNoStore
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	next, err := MergeTodos(s.items[sessionID], patch, merge)
	if err != nil {
		return nil, err
	}
	s.items[sessionID] = next
	return append([]Todo(nil), next...), nil
}

// Get returns a copy of the session list.
func (s *TodoStore) Get(sessionID string) []Todo {
	if s == nil {
		return nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return append([]Todo(nil), s.items[sessionID]...)
}
