# Reviewing saved answers

Check for `supportsSpeedtestReview: true` on the player's `vopReadyNotification`.
[VERONA 5.2](https://github.com/verona-interfaces/player/blob/93c472f73158ec6538de0e5fe09602f315cab615/playerapi.yaml#L313-L385)
defines page navigation and print layout. It has no read-only replay flag. The two extra fields
are specific to this player. Keep `printMode` and `startPage` independent of activation.

Set `playerConfig.speedtestReview` to the boolean `true` in the host's `vopStartCommand`.
This is an opt-in Speedtest extension. Use it in a separate review session after the timed attempt.
With the option omitted, starting with a saved attempt still continues at the next item or shows the outro.

For example, given the original unit definition and the data parts collected for that attempt:

```ts
const start = {
  type: 'vopStartCommand',
  sessionId: 'review-42',
  unitDefinition: JSON.stringify(unit),
  unitState: { dataParts },
  playerConfig: { speedtestReview: true, startPage: '2' }
};
```

Page IDs are one-based strings. Omit `startPage` to open the first page with a valid saved answer.
Supply the accumulated data parts for all pages you want to review. A missing or unreadable requested
answer shows an error and cannot start a live attempt. To switch pages, send
`{ type: 'vopPageNavigationCommand', sessionId: 'review-42', target: '1' }` from the parent window.
The player reports only `playerState.currentPage` and `playerState.validPages` in its state notifications.
It ignores unavailable targets, commands for other sessions and answer input, including keyboard entry.
The host remains responsible for authorization and for matching a saved attempt to its original unit.

The player reads the recorded value in `question_N` (zero-based). Review also supports original
1.0.0 definitions with string answers and either `responseData_PageN` (one-based, variable
`speedtest_N` with a zero-based suffix) or `question_N`. It skips ambiguous records and unsupported
layouts such as mixed image and text questions in a legacy unit. Review displays the submitted value.
A stored number cannot recover leading zeroes, empty digit positions or a sequence of keystrokes.
No new answer, score, elapsed time or automatic unit navigation request is emitted.
