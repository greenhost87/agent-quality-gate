import { describe, expect, it } from 'bun:test';
import { decideFollowUp } from '#system/gate/quality-gate-run/quality-gate-run.ts';
import { QUALITY_GATE_FOLLOW_UP_BUDGET } from '#system/config/tuning/tuning.ts';
import { baseFollowUp } from './quality-gate-follow-up-support.js';

describe('decideFollowUp', () => {
  it('returns none when there is no follow-up message', () => {
    expect(decideFollowUp(undefined, 0)).toEqual({ action: 'none' });
  });

  it('continues for early attempts within the budget', () => {
    expect(decideFollowUp(baseFollowUp, 0)).toEqual({
      action: 'continue',
      message: baseFollowUp,
    });
    expect(decideFollowUp(baseFollowUp, 1)).toEqual({
      action: 'continue',
      message: baseFollowUp,
    });
  });

  it('escalates on the final allowed attempt', () => {
    const decision = decideFollowUp(baseFollowUp, QUALITY_GATE_FOLLOW_UP_BUDGET - 1);
    expect(decision.action).toBe('escalate');
    if (decision.action === 'none') {
      throw new Error('expected escalate');
    }
    expect(decision.message).toContain(baseFollowUp);
    expect(decision.message).toContain(
      'Retry budget exhausted. Stop and report the blocker to the user.',
    );
  });

  it('returns none once the budget is exhausted', () => {
    expect(decideFollowUp(baseFollowUp, QUALITY_GATE_FOLLOW_UP_BUDGET)).toEqual({ action: 'none' });
    expect(decideFollowUp(baseFollowUp, QUALITY_GATE_FOLLOW_UP_BUDGET + 1)).toEqual({
      action: 'none',
    });
  });
});
