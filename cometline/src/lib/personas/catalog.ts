import type { BuiltinPersonaId } from './builtins';

export interface CatalogPersona {
	id: Exclude<BuiltinPersonaId, 'orb'>;
	name: string;
}

export const CATALOG_PERSONAS: CatalogPersona[] = [
	{
		id: 'minako',
		name: 'Minako'
	},
	{
		id: 'souma',
		name: 'Souma'
	}
];
