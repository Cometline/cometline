/** Stands in for a secret CometMind keeps. Sending it back keeps the stored value. */
export const STORED_SECRET = '__REDACTED__';

export const STORED_SECRET_PLACEHOLDER = 'Saved. Type to replace.';

export const isStoredSecret = (value: string | undefined) => value === STORED_SECRET;
