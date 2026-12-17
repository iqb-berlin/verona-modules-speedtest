import { Unit } from 'common/interfaces/unit';
import { parseUnitDefinition } from 'common/services/unit-validation';
import { WordSelectComponent } from './item-view/question/word-select.component';

export type SavedAnswer = number | number[];
export type Review = { unit: Unit; answers: Map<string, SavedAnswer> };

interface LegacyItem {
  text?: string;
  imgSrc?: string;
  answers: string[];
}

// Only review can open the original string answers. Never use a converted unit to run a timed test.
function legacyUnit(definition: string): Unit | undefined {
  const unit = JSON.parse(definition) as Omit<Unit, 'questions'> & { questions: LegacyItem[] };
  if (unit.version !== '1.0.0' || !Array.isArray(unit.questions) ||
    !unit.questions.every(item => item && Array.isArray(item.answers) &&
      item.answers.every(answer => typeof answer === 'string') &&
      (item.text === undefined || typeof item.text === 'string') &&
      (item.imgSrc === undefined || typeof item.imgSrc === 'string'))) return undefined;
  const images = unit.questions.some(item => item.imgSrc);
  if (images && !unit.questions.every(item => item.imgSrc)) return undefined;
  return {
    type: unit.type,
    version: unit.version,
    layout: unit.layout,
    buttonColor: unit.buttonColor,
    questionType: images ? 'image' : 'text',
    answerType: 'text',
    questions: unit.questions.map(item => ({
      text: item.text, src: item.imgSrc, answers: item.answers.map(text => ({ text }))
    }))
  };
}

function readValue(raw: string | undefined, id: string, index: number): unknown {
  if (!raw) return undefined;
  let records: unknown;
  try {
    records = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (!Array.isArray(records)) return undefined;
  const matches = (records as unknown[]).filter((record): record is Record<string, unknown> =>
    typeof record === 'object' && record !== null && 'id' in record && record.id === id);
  if (matches.length !== 1) return undefined;
  const record = matches[0];
  if (record['status'] !== 'VALUE_CHANGED' && record['status'] !== 'CODING_COMPLETE') return undefined;
  const subform = record['subform'] ?? record['subForm'];
  if (subform !== undefined && subform !== index && subform !== String(index)) return undefined;
  return record['value'];
}

function isAnswer(unit: Unit, index: number, value: unknown): value is SavedAnswer {
  const item = unit.questions[index];
  if (!item) return false;
  if (unit.answerType === 'number') return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
  const words = unit.questionType === 'word-select';
  const count = words ?
    WordSelectComponent.wordCount(item.text ?? '') :
    item.answers?.length ?? 0;
  if (count === 0 || Array.isArray(value) !== (words || !!unit.multipleSelection)) return false;
  const indices: unknown[] = Array.isArray(value) ? value : [value];
  return indices.every(i => typeof i === 'number' && Number.isSafeInteger(i) && i >= 0 && i < count) &&
    new Set(indices).size === indices.length;
}

export function readReview(definition: string, parts: Record<string, string>): Review | undefined {
  const parsed = parseUnitDefinition(definition);
  const unit = parsed.error === 'incompatible-version' ? legacyUnit(definition) : parsed.unit;
  if (!unit || !Array.isArray(unit.questions)) return undefined;
  const answers = new Map<string, SavedAnswer>();
  unit.questions.forEach((_, index) => {
    const page = String(index + 1);
    // Generations 0/1 wrote one-based pages. Generation 2 already used zero-based questions.
    const raw = parts[`question_${index}`];
    const legacy = unit.version === '1.0.0' ? parts[`responseData_Page${page}`] : undefined;
    if (raw !== undefined && legacy !== undefined) return;
    const value = raw === undefined ?
      readValue(legacy, `speedtest_${index}`, index) :
      readValue(raw, 'value', index);
    if (isAnswer(unit, index, value)) answers.set(page, value);
  });
  return { unit, answers };
}
