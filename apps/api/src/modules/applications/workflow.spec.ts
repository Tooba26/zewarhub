import { STORE_STATUSES, TRANSITIONS, staffTransitions } from '@zewarhub/contracts';
import { describe, expect, it } from 'vitest';
import { AppException } from '../../platform/errors/app.exception.js';
import { checkTransition, type HumanActor } from './workflow.js';

const actor = (as: HumanActor['as']): HumanActor => ({ kind: 'human', userId: 'u1', as });
const statusOf = (fn: () => unknown) => {
  try {
    fn();
    return 200;
  } catch (error) {
    if (error instanceof AppException) return error.getStatus();
    throw error;
  }
};

describe('store status workflow', () => {
  it('lists exactly the transitions in the plan', () => {
    expect(TRANSITIONS.map((t) => `${t.from}>${t.to}:${t.by}`)).toEqual([
      'DRAFT>SUBMITTED:OWNER',
      'MORE_INFO_REQUIRED>SUBMITTED:OWNER',
      'SUBMITTED>UNDER_REVIEW:REVIEWER',
      'UNDER_REVIEW>MORE_INFO_REQUIRED:REVIEWER',
      'UNDER_REVIEW>APPROVED:ADMIN',
      'UNDER_REVIEW>REJECTED:ADMIN',
      'APPROVED>SUSPENDED:ADMIN',
      'SUSPENDED>UNDER_REVIEW:ADMIN',
      'SUSPENDED>REJECTED:ADMIN',
      'REJECTED>UNDER_REVIEW:ADMIN',
    ]);
  });

  it('refuses every unlisted change with 409, whoever asks', () => {
    for (const from of STORE_STATUSES) {
      for (const to of STORE_STATUSES) {
        if (TRANSITIONS.some((t) => t.from === from && t.to === to)) continue;
        for (const as of ['OWNER', 'REVIEWER', 'ADMIN'] as const) {
          expect(statusOf(() => checkTransition(from, to, actor(as), 'a good reason'))).toBe(409);
        }
      }
    }
  });

  it('lets only the right role make each listed change', () => {
    for (const t of TRANSITIONS) {
      const allowed = {
        OWNER: t.by === 'OWNER',
        REVIEWER: t.by === 'REVIEWER',
        ADMIN: t.by === 'REVIEWER' || t.by === 'ADMIN',
      };
      for (const as of ['OWNER', 'REVIEWER', 'ADMIN'] as const) {
        expect(
          statusOf(() => checkTransition(t.from, t.to, actor(as), 'a good reason')),
          `${t.from} > ${t.to} as ${as}`,
        ).toBe(allowed[as] ? 200 : 403);
      }
    }
  });

  it('requires a reason for decisions, requests and reopening', () => {
    expect(statusOf(() => checkTransition('UNDER_REVIEW', 'APPROVED', actor('ADMIN'), ''))).toBe(
      400,
    );
    expect(statusOf(() => checkTransition('UNDER_REVIEW', 'REJECTED', actor('ADMIN'), '  '))).toBe(
      400,
    );
    expect(
      statusOf(() =>
        checkTransition('UNDER_REVIEW', 'MORE_INFO_REQUIRED', actor('REVIEWER'), null),
      ),
    ).toBe(400);
    expect(
      statusOf(() => checkTransition('REJECTED', 'UNDER_REVIEW', actor('ADMIN'), undefined)),
    ).toBe(400);
    // Claiming a case and submitting need no reason.
    expect(
      statusOf(() => checkTransition('SUBMITTED', 'UNDER_REVIEW', actor('REVIEWER'), null)),
    ).toBe(200);
    expect(statusOf(() => checkTransition('DRAFT', 'SUBMITTED', actor('OWNER'), null))).toBe(200);
  });

  it('accepts no actor that is not a person', () => {
    const system = { kind: 'system', userId: 'risk-engine', as: 'ADMIN' } as unknown as HumanActor;
    expect(() => checkTransition('UNDER_REVIEW', 'REJECTED', system, 'High risk score')).toThrow(
      /Only a person/,
    );
    const nobody = { kind: 'human', userId: '', as: 'ADMIN' } as HumanActor;
    expect(() => checkTransition('UNDER_REVIEW', 'REJECTED', nobody, 'reason')).toThrow(
      /Only a person/,
    );
  });

  it('offers reviewers only reviewer actions, and admins everything staff can do', () => {
    expect(staffTransitions('UNDER_REVIEW', 'REVIEWER').map((t) => t.to)).toEqual([
      'MORE_INFO_REQUIRED',
    ]);
    expect(staffTransitions('UNDER_REVIEW', 'ADMIN').map((t) => t.to)).toEqual([
      'MORE_INFO_REQUIRED',
      'APPROVED',
      'REJECTED',
    ]);
    expect(staffTransitions('DRAFT', 'ADMIN')).toEqual([]);
    expect(staffTransitions('APPROVED', 'REVIEWER')).toEqual([]);
  });
});
