// Values the server and the browser both need, so each is written once.
export const TIME_ZONE = 'Europe/Berlin';

/** The width of the printed page on screen (A4 at 96 dpi), in pixels. */
export const PAGE_WIDTH = 794;

// career-ops' own statuses that the app treats specially, and the names it shows.
export const NEW_STATUS = 'Speculative';
export const INTERESTED_STATUS = 'Evaluated';
export const UNFIT_STATUS = 'SKIP';
export const APPLIED_STATUS = 'Applied';
// A CV or letter can only be written before applying.
export const WRITING_STATUSES = [NEW_STATUS, INTERESTED_STATUS];
export const STATUS_NAMES = { [NEW_STATUS]: 'New', [INTERESTED_STATUS]: 'Interested', [UNFIT_STATUS]: 'Unfit' };

/** The documents written for a job, and the tracker column that links each. */
export const DOCS = { cv: { column: 'CV', title: 'CV' }, letter: { column: 'Cover letter', title: 'Cover letter' } };

/** The languages a document can be written in; '' follows the job description. */
export const LANGUAGES = { '': null, en: 'English', de: 'German', fr: 'French', es: 'Spanish', it: 'Italian' };

/** The parts of a cover letter: name, label and text box height. */
export const LETTER_FIELDS = [['greeting', 'Greeting', 1], ['opening', 'Why this role', 4], ['profile_intro', 'About you', 4],
  ['achievements', 'Achievements, one per line as "lead: result"', 4], ['problems_section', 'Why this company', 4],
  ['closing', 'Closing', 3], ['valediction', 'Sign-off', 1]];

/** How often the app can scan, in hours. */
export const FREQUENCIES = { 6: 'Every 6 hours', 12: 'Every 12 hours', 24: 'Once a day', 48: 'Every 2 days', 168: 'Once a week' };

export const DESCRIPTION_HEADING = '## Job description';

/** The posting's own text from a saved file, without the title and link above it. */
export const descriptionOf = (saved) => saved.split(/^## Job description[ \t]*$/im).at(-1).trim();
