import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { LatexPipe } from 'common/latex.pipe';

/* Fills the question area and scales the image down into it, never up. Image and caption stay together:
   the image box is at most as big as the image, the caption centred below it. The parent must let this
   component fill the area instead of placing it by margins; --lean-x and --lean-y place both, centred if
   not set. */
@Component({
  selector: 'speedtest-player-image-question',
  imports: [LatexPipe],
  template: `
    <figure>
      <img [src]="src" [alt]="caption">
      @if (caption) {
        <figcaption class="latex-block" data-cy="image-question-text" [innerHTML]="caption | latex: latex"></figcaption>
      }
    </figure>
  `,
  changeDetection: ChangeDetectionStrategy.Eager,
  styles: `
    :host {
      display: block;
      min-height: 0;
      min-width: 0;
    }
    figure {
      height: 100%;
      margin: 0;
      display: grid;
      grid-template-rows: minmax(0, auto) auto;
      grid-template-columns: minmax(0, max-content);
      align-content: var(--lean-y, center);
      justify-content: var(--lean-x, center);
      gap: 5px;
    }
    img {
      display: block;
      max-width: 100%;
      max-height: 100%;
      min-height: 0;
      min-width: 0;
      justify-self: center;
      object-fit: scale-down;
    }
    figcaption {
      font-size: var(--font-size-base);
      text-align: center;
    }
  `
})
export class ImageQuestionComponent {
  @Input() src = '';
  @Input() caption = '';
  @Input() latex = false;
}
