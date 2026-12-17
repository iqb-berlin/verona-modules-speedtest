import type { Mock } from 'vitest';
import {
  ComponentFixture, TestBed
} from '@angular/core/testing';
import { Subject } from 'rxjs';
import { Unit } from 'common/interfaces/unit';
import { defaultOutroText } from 'common/constants';
import { UNIT_PARSE_ERROR_MESSAGES } from 'common/services/unit-validation';
import { AppComponent } from './app.component';
import { Response, StartCommand, VeronaAPIService } from './verona-api.service';

/* A unit of text questions, each offering the answers "richtig" (index 0) and "falsch" (index 1).
   One entry of correctAnswerPerQuestion per question; undefined leaves a question without a solution. */
function textUnit(correctAnswerPerQuestion: (number | number[] | undefined)[]): Unit {
  return {
    type: 'speedtest-unit-defintion',
    version: '2.1.0',
    layout: 'column',
    questionType: 'text',
    answerType: 'text',
    questions: correctAnswerPerQuestion.map((correctAnswer, index) => ({
      text: `Frage ${index + 1}`,
      answers: [{ text: 'richtig' }, { text: 'falsch' }],
      correctAnswer: correctAnswer
    }))
  };
}

function unitWithoutSolutions(questionCount: number): Unit {
  return textUnit(new Array<undefined>(questionCount).fill(undefined));
}

/* Builds the dataParts of a unit state as the player itself would have written them.
   lastAnsweredIndex is an index, not a count: 2 means the questions 0, 1 and 2 were answered,
   so totalCorrect and totalWrong have to add up to 3. */
function dataPartsFor(lastAnsweredIndex: number, totalCorrect: number, totalWrong: number): Record<string, string> {
  return {
    activeQuestionIndex: JSON.stringify([
      { id: 'activeQuestionIndex', status: 'VALUE_CHANGED', value: lastAnsweredIndex }
    ]),
    sums: JSON.stringify([
      { id: 'total_correct', status: 'VALUE_CHANGED', value: totalCorrect },
      { id: 'total_wrong', status: 'VALUE_CHANGED', value: totalWrong }
    ])
  };
}

describe('AppComponent', () => {
  let fixture: ComponentFixture<AppComponent>;
  let component: AppComponent;
  let sendState: Mock;
  let sendNavRequest: Mock;

  /* Returns the responseData of the most recent sendState call. */
  function lastState(): Record<string, Response[]> {
    return sendState.mock.lastCall![0] as Record<string, Response[]>;
  }

  beforeEach(async () => {
    // Give each test its own host channel.
    VeronaAPIService.startCommand = new Subject<StartCommand>();
    sendState = vi.spyOn(VeronaAPIService, 'sendState').mockReturnValue(undefined);
    sendNavRequest = vi.spyOn(VeronaAPIService, 'sendNavRequest').mockReturnValue(undefined);
    vi.spyOn(VeronaAPIService, 'sendReady').mockReturnValue(undefined);

    await TestBed.configureTestingModule({ imports: [AppComponent] }).compileComponents();
    fixture = TestBed.createComponent(AppComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  describe('response data', () => {
    // The units have a question to spare so that onResponse advances normally
    // instead of taking the end-of-unit branch, which is covered separately below.
    it('marks a correct answer with code and score 1', () => {
      component.unit = textUnit([0, 1]);

      component.onResponse(0);

      expect(lastState()['question_0'][0]).toEqual(expect.objectContaining({
        id: 'value', value: 0, code: 1, score: 1, subform: '0'
      }));
    });

    it('marks a wrong answer with code and score 0', () => {
      component.unit = textUnit([0, 1]);

      component.onResponse(1);

      expect(lastState()['question_0'][0]).toEqual(expect.objectContaining({ value: 1, code: 0, score: 0 }));
    });

    it('leaves code and score undefined when the question has no correct answer', () => {
      component.unit = textUnit([undefined, undefined]);

      component.onResponse(0);

      expect(lastState()['question_0'][0].code).toBeUndefined();
      expect(lastState()['question_0'][0].score).toBeUndefined();
    });

    it('reports the time spent on the question', () => {
      component.unit = textUnit([0, 0]);

      component.onResponse(0);

      const time = lastState()['question_0'][1];
      expect(time.id).toBe('time');
      expect(time.value).toBeGreaterThanOrEqual(0);
      expect(time.subform).toBe('0');
    });

    it('compares a multiple-selection answer as a whole', () => {
      component.unit = textUnit([[0, 1]]);

      component.onResponse([0, 1]);

      expect(lastState()['question_0'][0].code).toBe(1);
    });

    it('counts correct and wrong answers across questions', () => {
      component.unit = textUnit([0, 0, 0]);

      component.onResponse(0); // correct
      component.onResponse(1); // wrong
      component.onResponse(0); // correct

      expect(lastState()['sums']).toEqual([
        expect.objectContaining({ id: 'total_correct', value: 2 }),
        expect.objectContaining({ id: 'total_wrong', value: 1 })
      ]);
    });

    it('requests navigation once the last question is answered', () => {
      component.unit = textUnit([0]);

      component.onResponse(0);

      expect(component.showOutroPage).toBe(true);
      expect(sendNavRequest).toHaveBeenCalled();
    });
  });

  describe('outro page', () => {
    function outroAfterLastAnswer(unit: Unit): string {
      component.unit = unit;
      component.onResponse(0);
      fixture.detectChanges();
      return (fixture.nativeElement as HTMLElement).querySelector('.outro')!.textContent.trim();
    }

    it('shows the text of the unit', () => {
      expect(outroAfterLastAnswer({ ...textUnit([0]), outroText: 'Geschafft!' })).toBe('Geschafft!');
    });

    it('shows the default text when the unit sets none or an empty one', () => {
      expect(outroAfterLastAnswer(textUnit([0]))).toBe(defaultOutroText);
      expect(outroAfterLastAnswer({ ...textUnit([0]), outroText: '' })).toBe(defaultOutroText);
    });
  });

  describe('saved answer review', () => {
    let sendReviewPage: Mock;
    const record = (value: number | number[]) => JSON.stringify([{ id: 'value', status: 'CODING_COMPLETE', value }]);

    function start(unit: Unit, dataParts: Record<string, string>, startPage?: string): void {
      VeronaAPIService.handleMessage({
        type: 'vopStartCommand', sessionId: 'review', unitDefinition: JSON.stringify(unit),
        playerConfig: { speedtestReview: true, startPage }, unitState: { dataParts }
      });
      vi.runOnlyPendingTimers();
      fixture.detectChanges();
    }

    beforeEach(() => {
      vi.useFakeTimers();
      sendReviewPage = vi.spyOn(VeronaAPIService, 'sendReviewPage').mockReturnValue(undefined);
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('advertises opt-in review and reports only VERONA 5.2 page state', () => {
      vi.spyOn(VeronaAPIService, 'sendReady').mockRestore();
      sendReviewPage.mockRestore();
      const host = vi.spyOn(window.parent, 'postMessage').mockImplementation(() => undefined);
      try {
        VeronaAPIService.sendReady();
        expect(host.mock.calls[0][0]).toMatchObject({ type: 'vopReadyNotification', supportsSpeedtestReview: true });
        start(textUnit([0]), { question_0: record(1) });
        expect(host.mock.calls[1][0]).toEqual({
          type: 'vopStateChangedNotification', sessionId: 'review',
          timeStamp: new Date().toISOString(), playerState: { validPages: { 1: '1' }, currentPage: '1' }
        });
      } finally {
        host.mockRestore();
      }
    });

    it('only offers recorded pages, ignores foreign commands and never submits a response', () => {
      start(textUnit([1, 0, 0]), { question_0: record(0), question_2: record(1) });
      expect(sendReviewPage).toHaveBeenCalledWith('1', ['1', '3']);
      expect(component.savedAnswer).toBe(0);
      const go = (sessionId: string, target: string) => {
        VeronaAPIService.handleMessage({ type: 'vopPageNavigationCommand', sessionId, target });
      };
      go('foreign', '3');
      go('review', '2');
      expect(component.activeItemIndex).toBe(0);
      go('review', '3');
      expect(component.savedAnswer).toBe(1);
      expect(component.activeItemIndex).toBe(2);
      component.onResponse(0);
      expect(component.sumCorrect).toBe(0);
      expect(sendState).not.toHaveBeenCalled();
      expect(sendNavRequest).not.toHaveBeenCalled();
    });

    it('leaves a saved zero untouched after keyboard input', () => {
      const unit = { ...textUnit([12]), answerType: 'number' as const };
      start(unit, { question_0: record(0) });
      const host = fixture.nativeElement as HTMLElement;
      const boxes = () => host.querySelector('speedtest-player-number-boxes')?.textContent?.trim();
      expect(boxes()).toBe('0');
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '5' }));
      fixture.detectChanges();
      expect(boxes()).toBe('0');
      expect(host.querySelector('speedtest-player-next-button, speedtest-player-keypad')).toBeNull();
      expect(sendState).not.toHaveBeenCalled();
    });

    it('keeps the original timed flow on the next start', () => {
      const unit = textUnit([1, 0]);
      start(unit, { question_1: record(1) }, '2');
      expect(component.savedAnswer).toBe(1);
      VeronaAPIService.handleMessage({
        type: 'vopStartCommand', sessionId: 'normal', unitDefinition: JSON.stringify(unit),
        unitState: { dataParts: dataPartsFor(0, 0, 1) }
      });
      vi.runOnlyPendingTimers();
      expect(component.savedAnswer).toBeUndefined();
      expect(component.activeItemIndex).toBe(1);
      component.onResponse(0);
      expect(component.sumWrong).toBe(1);
      expect(sendNavRequest).toHaveBeenCalledOnce();
    });

    it('never falls back to a live attempt for an invalid start page or answer', () => {
      start(textUnit([0]), { question_0: record(0) }, '2');
      expect(component.unit).toBeUndefined();
      expect(component.loadErrorMessage).toBeTruthy();
      start(textUnit([0]), { question_0: record(3) });
      expect(component.unit).toBeUndefined();
      expect(sendState).not.toHaveBeenCalled();
    });
  });

  describe('resuming a unit', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    function start(unit: Unit, dataParts?: Record<string, string>): void {
      VeronaAPIService.startCommand.next({
        type: 'vopStartCommand',
        sessionId: 'session-1',
        unitDefinition: JSON.stringify(unit),
        ...(dataParts ? { unitState: { dataParts } } : {})
      });
      vi.runOnlyPendingTimers();
    }

    it('starts at the first question when there is no previous state', () => {
      start(unitWithoutSolutions(4));

      expect(component.activeItemIndex).toBe(0);
      expect(component.showOutroPage).toBe(false);
    });

    it('continues after the last answered question', () => {
      start(unitWithoutSolutions(6), dataPartsFor(2, 2, 1));

      expect(component.activeItemIndex).toBe(3);
    });

    it('restores the running totals', () => {
      start(unitWithoutSolutions(6), dataPartsFor(2, 2, 1));

      expect(component.sumCorrect).toBe(2);
      expect(component.sumWrong).toBe(1);
    });

    it('shows the outro page when every question was already answered', () => {
      start(unitWithoutSolutions(3), dataPartsFor(2, 2, 1));

      expect(component.showOutroPage).toBe(true);
    });
  });

  /* Which definitions are rejected, and why, is covered in unit-validation.spec.ts.
     These only pin down what the player does with the outcome. */
  describe('a unit that cannot be read', () => {
    beforeEach(() => {
      vi.useFakeTimers();
      // The player logs the reason; keep it out of the test output.
      vi.spyOn(console, 'error').mockReturnValue(undefined);
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    function startWith(unitDefinition: string): void {
      VeronaAPIService.startCommand.next({
        type: 'vopStartCommand', sessionId: 'session-1', unitDefinition
      });
      vi.runOnlyPendingTimers();
    }

    it('shows the error instead of the unit', () => {
      startWith('{ not json');

      expect(component.loadErrorMessage).toBe(UNIT_PARSE_ERROR_MESSAGES['invalid-json']);
      expect(component.unit).toBeUndefined();
    });

    it('names the actual reason', () => {
      startWith(JSON.stringify({ ...unitWithoutSolutions(1), version: '1.1.0' }));

      expect(component.loadErrorMessage).toBe(UNIT_PARSE_ERROR_MESSAGES['incompatible-version']);
    });

    it('logs the reason', () => {
      startWith('{ not json');

      expect(console.error).toHaveBeenCalledWith(expect.stringContaining(UNIT_PARSE_ERROR_MESSAGES['invalid-json']));
    });

    it('still answers the host so it does not keep waiting', () => {
      startWith('{ not json');

      expect(sendState).toHaveBeenCalled();
    });

    it('clears the error when a valid unit follows', () => {
      startWith('{ not json');

      startWith(JSON.stringify(unitWithoutSolutions(2)));

      expect(component.loadErrorMessage).toBeUndefined();
      expect(component.unit).toBeDefined();
    });
  });
});
