import { parseUnitDefinition } from 'common/services/unit-validation';
import { readReview } from './review';

const definition = {
  type: 'speedtest-unit-defintion',
  version: '2.1.0',
  layout: 'column',
  questionType: 'text',
  answerType: 'text',
  questions: [{ text: 'Question', answers: [{ text: 'A' }, { text: 'B' }], correctAnswer: 1 }]
};

const record = (value: unknown) => ({ id: 'value', status: 'CODING_COMPLETE', value });

describe('review data', () => {
  it('accepts both result formats of the original units only for review', () => {
    const original = JSON.stringify({
      type: definition.type, version: '1.0.0', layout: 'column',
      questions: [{ text: 'Question', answers: ['A', 'B'] }]
    });
    const pages = { responseData_Page1: JSON.stringify([{ id: 'speedtest_0', status: 'VALUE_CHANGED', value: 0 }]) };
    expect(parseUnitDefinition(original).error).toBe('incompatible-version');
    expect(readReview(original, pages)?.answers.get('1')).toBe(0);
    expect(readReview(original, pages)?.unit.questions[0].answers[0].text).toBe('A');
    const questions = { question_0: JSON.stringify([record(1)]) };
    expect(readReview(original, questions)?.answers.get('1')).toBe(1);
    expect(readReview(original, { ...questions, ...pages })?.answers.size).toBe(0);
    expect(readReview(JSON.stringify(definition), pages)?.answers.size).toBe(0);
  });

  it('rejects missing, invalid and ambiguous answers without inventing a selection', () => {
    const invalid = [
      '{', '{}', '[]', JSON.stringify([record(1), record(0)]),
      JSON.stringify([{ ...record(0), subform: '2' }]),
      JSON.stringify([{ ...record(0), status: 'NOT_REACHED' }]),
      ...[null, -1, 0.5, 2, '0', false, [1]].map(value => JSON.stringify([record(value)]))
    ];
    invalid.forEach((question) => {
      expect(readReview(JSON.stringify(definition), { question_0: question })?.answers.size).toBe(0);
    });
  });

  it('allows empty or multiple selections and validates word indices against the rendered words', () => {
    const read = (unit: object, value: number[]) =>
      readReview(JSON.stringify(unit), { question_0: JSON.stringify([record(value)]) })?.answers.get('1');
    const multiple = { ...definition, multipleSelection: true };
    expect(read(multiple, [])).toEqual([]);
    expect(read(multiple, [0, 1])).toEqual([0, 1]);
    expect(read(multiple, [1, 1])).toBeUndefined();
    const words = { ...definition, questionType: 'word-select', questions: [{ text: 'Äpfel, 42 Birnen!' }] };
    expect(read(words, [1])).toEqual([1]);
    expect(read(words, [2])).toBeUndefined();
  });
});
