package settingsapply

// Desktop top-level keys that belong in cometline-desktop.json, not the runtime settings file.
var desktopTopLevelKeys = []string{"appearance", "shortcuts", "app"}

// StripDesktopKeys returns a copy of doc without appearance/shortcuts/app.
func StripDesktopKeys(doc map[string]any) map[string]any {
	out := deepCloneMap(doc)
	for _, key := range desktopTopLevelKeys {
		delete(out, key)
	}
	return out
}

// DesktopKeysInPatch lists desktop-owned top-level keys present in patch.
func DesktopKeysInPatch(patch map[string]any) []string {
	if patch == nil {
		return nil
	}
	var found []string
	for _, key := range desktopTopLevelKeys {
		if _, ok := patch[key]; ok {
			found = append(found, key)
		}
	}
	return found
}
