import config from '../config/subjects.json' with { type: 'json' };

export const BUNDLED_SUBJECT_IDS = config.subjects.map(({ id }) => id);
export const ACTIVE_SUBJECTS = [...config.subjects, ...config.optional];
export const LEGACY_SUBJECTS = config.legacy;
export const ACTIVE_SUBJECT_IDS = ACTIVE_SUBJECTS.map(({ id }) => id);
export const SUBJECT_IDS = [...ACTIVE_SUBJECT_IDS, ...LEGACY_SUBJECTS.map(({ id }) => id)];
const merged = new Map(LEGACY_SUBJECTS.map(({ id, mergedInto }) => [id, mergedInto]));
export const currentSubject = (id) => merged.get(id) ?? id;
