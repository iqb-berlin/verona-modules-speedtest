import { Component, HostListener, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { switchMap, timer, map } from 'rxjs';
import { readReview, Review, SavedAnswer } from './review';
import { FileService } from 'common/services/file.service';
import { Unit } from 'common/interfaces/unit';
import { defaultOutroText } from 'common/constants';
import { UnitParseError, UNIT_PARSE_ERROR_MESSAGES, parseUnitDefinition } from 'common/services/unit-validation';
import { ItemViewComponent } from './item-view/item-view.component';
import { StartCommand, PageCommand, VeronaAPIService, Response } from './verona-api.service';

@Component({
  selector: 'speedtest-player',
  imports: [ItemViewComponent, MatButton, MatIcon],
  template: `
    @if (isStandalone) {
      <button mat-raised-button class="load-button" (click)="upload.click()">
        Unit laden
        <mat-icon>file_upload</mat-icon>
      </button>
    }

    <input type="file" hidden accept=".json, .voud" #upload
           (change)="loadUnitFromFile($event.target)">

    @if (unit && unit.questions.length > 0 && !showOutroPage) {
      <speedtest-player-item-view [item]="unit.questions[activeItemIndex]"
                                  [unit]="unit"
                                  [savedAnswer]="savedAnswer"
                                  (responseGiven)="onResponse($event)">
      </speedtest-player-item-view>
    }

    @if (showOutroPage) {
      <div class="outro">{{ outroText() }}</div>
    }

    @if (loadErrorMessage) {
      <div class="load-error">
        Diese Unit kann nicht geladen werden.<br>
        ({{ loadErrorMessage }})
      </div>
    }
  `,
  changeDetection: ChangeDetectionStrategy.Eager,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      align-items: center;
      height: 100vh;
    }
    .load-button {
      position: absolute;
      right: 0;
    }
    .outro {
      margin: auto;
      font-size: x-large;
    }
    .load-error {
      margin: auto;
      font-size: x-large;
      text-align: center;
    }
  `
})
export class AppComponent implements OnInit {
  isStandalone = window === window.parent;
  unit: Unit | undefined;
  activeItemIndex: number = 0;
  activeItemStartTime: number = Date.now();
  showOutroPage: boolean = false;
  loadErrorMessage: string | undefined;
  sumCorrect: number = 0;
  sumWrong: number = 0;

  private review?: Review;
  savedAnswer?: SavedAnswer;

  @HostListener('window:message', ['$event'])
  onMessage(event: MessageEvent<StartCommand | PageCommand>): void {
    if (event.source === window.parent && event.data) VeronaAPIService.handleMessage(event.data);
  }

  constructor() {
    VeronaAPIService.pageCommand.pipe(takeUntilDestroyed()).subscribe(page => this.showPage(page));
    VeronaAPIService.startCommand.pipe(
      // Destroy the previous view first. A new start cancels any pending load.
      switchMap((message) => {
        this.resetUnitState();
        return timer(0).pipe(map(() => message));
      }),
      takeUntilDestroyed()
    ).subscribe(message => this.start(message));
  }

  ngOnInit(): void {
    VeronaAPIService.sendReady();
  }

  private start(message: StartCommand): void {
    if (message.playerConfig?.speedtestReview === true) {
      this.review = readReview(message.unitDefinition, message.unitState?.dataParts ?? {});
      const page = message.playerConfig.startPage ?? this.review?.answers.keys().next().value;
      if (!page || !this.showPage(page)) {
        this.review = undefined;
        this.loadErrorMessage = 'Keine lesbare Antwort für diese Seite gespeichert.';
      }
      return;
    }
    if (!message.unitDefinition) return;
    const result = parseUnitDefinition(message.unitDefinition);
    if (result.error) {
      this.showLoadError(result.error);
      VeronaAPIService.sendState({});
      return;
    }
    this.unit = result.unit;
    if (message.unitState?.dataParts !== undefined && Object.keys(message.unitState?.dataParts).length > 0) {
      const { dataParts } = message.unitState;
      const sums = JSON.parse(dataParts['sums']) as Response[];
      // Add 1 because the stored index has already been seen and answered
      const lastAnswered = JSON.parse(dataParts['activeQuestionIndex']) as Response[];
      this.activeItemIndex = Number(lastAnswered[0].value) + 1;
      this.sumCorrect = Number(sums[0].value);
      this.sumWrong = Number(sums[1].value);
      if (this.activeItemIndex >= this.unit.questions.length) this.showOutroPage = true;
    }
    VeronaAPIService.sendState({});
  }

  private showPage(page: string): boolean {
    const answer = this.review?.answers.get(page);
    if (!this.review || answer === undefined) return false;
    this.unit = this.review.unit;
    this.activeItemIndex = Number(page) - 1;
    this.savedAnswer = answer;
    VeronaAPIService.sendReviewPage(page, [...this.review.answers.keys()]);
    return true;
  }

  async loadUnitFromFile(eventTarget: EventTarget | null): Promise<void> {
    this.resetUnitState();
    const loadedUnit = await FileService.readFileAsText((eventTarget as HTMLInputElement).files?.[0] as File);
    const result = parseUnitDefinition(loadedUnit);
    if (result.error) {
      this.showLoadError(result.error);
      return;
    }
    this.unit = result.unit;
  }

  // Logged as well, so the reason also reaches the host's logs, where the screen is not seen.
  private showLoadError(error: UnitParseError): void {
    this.loadErrorMessage = UNIT_PARSE_ERROR_MESSAGES[error];
    console.error(`Speedtest-Player: ${this.loadErrorMessage}`);
  }

  private resetUnitState(): void {
    this.review = undefined;
    this.savedAnswer = undefined;
    this.unit = undefined;
    this.loadErrorMessage = undefined;
    this.activeItemIndex = 0;
    this.activeItemStartTime = Date.now();
    this.showOutroPage = false;
    this.sumCorrect = 0;
    this.sumWrong = 0;
  }

  onResponse(answer: number | number[]) {
    if (this.review || !this.unit || this.showOutroPage) return;
    const isCorrect = AppComponent.getIsCorrect(
      answer, this.unit?.questions[this.activeItemIndex].correctAnswer);
    if (isCorrect !== undefined) this.updateResultSums(isCorrect);
    VeronaAPIService.sendState(this.createResponseData(answer, isCorrect));
    this.gotoNextItem();
  }

  private static getIsCorrect(answer: number | number[],
                              correctAnswer: number | number[] | undefined): boolean | undefined {
    if (correctAnswer === undefined) return undefined;
    return JSON.stringify(answer) === JSON.stringify(correctAnswer);
  }

  private updateResultSums(isCorrect: boolean): void {
    if (isCorrect) {
      this.sumCorrect += 1;
    } else {
      this.sumWrong += 1;
    }
  }

  // The keys still say "question" for the item: results and stored states are read by these names.
  private createResponseData(answerValue: number | number[], isCorrect?: boolean): Record<string, Response[]> {
    let code;
    if (isCorrect === undefined) {
      code = undefined;
    } else {
      code = isCorrect ? 1 : 0;
    }

    return {
      [`question_${this.activeItemIndex}`]: [{
        id: 'value',
        status: 'CODING_COMPLETE',
        value: answerValue,
        subform: String(this.activeItemIndex),
        code: code,
        score: code
      }, {
        id: 'time',
        status: 'VALUE_CHANGED',
        value: Date.now() - this.activeItemStartTime,
        subform: String(this.activeItemIndex)
      }],
      sums: [
        {
          id: 'total_correct',
          status: 'VALUE_CHANGED',
          value: this.sumCorrect
        },
        {
          id: 'total_wrong',
          status: 'VALUE_CHANGED',
          value: this.sumWrong
        }
      ],
      activeQuestionIndex: [{
        id: 'activeQuestionIndex',
        status: 'VALUE_CHANGED',
        value: this.activeItemIndex
      }]
    };
  }

  // An empty text counts as unset, so the outro page is never blank.
  outroText(): string {
    return this.unit?.outroText || defaultOutroText;
  }

  private gotoNextItem(): void {
    if (!this.unit) throw Error();
    if (this.unit.questions.length > this.activeItemIndex + 1) {
      this.activeItemIndex += 1;
      this.activeItemStartTime = Date.now();
    } else {
      this.showOutroPage = true;
      VeronaAPIService.sendNavRequest();
    }
  }

  @HostListener('window:blur')
  onBlur() {
    VeronaAPIService.sendFocusChanged(false);
  }

  @HostListener('window:focus')
  onFocus() {
    VeronaAPIService.sendFocusChanged(true);
  }
}
