import { describe, expect, it } from 'vitest';
import { fromPartial } from '@total-typescript/shoehorn';
import type { Task } from '../../src/domain/types';
import { DEFAULT_PORTFOLIO_FILTERS, getActivePortfolioFilterNames, taskMatchesPortfolioFilters } from '../../src/domain/portfolioFilters';

describe('getActivePortfolioFilterNames', () => {
  it('lists the panel filters that differ from their defaults, in panel order', () => {
    expect(getActivePortfolioFilterNames(DEFAULT_PORTFOLIO_FILTERS)).toEqual([]);
    expect(getActivePortfolioFilterNames({
      ...DEFAULT_PORTFOLIO_FILTERS, effort: 'L', archive: 'all', priority: 'high'
    })).toEqual(['priority', 'effort']);
  });

  it('ignores the search text, which lives outside the panel', () => {
    expect(getActivePortfolioFilterNames({ ...DEFAULT_PORTFOLIO_FILTERS, search: 'beta' })).toEqual([]);
  });

  it('treats missing or invalid values as defaults', () => {
    expect(getActivePortfolioFilterNames(null)).toEqual([]);
    expect(getActivePortfolioFilterNames({ priority: 'urgent', blocked: 'blocked' } as never)).toEqual(['blocked']);
  });
});

describe('taskMatchesPortfolioFilters formatted text search', () => {
  it('matches plain words inside formatted descriptions', () => {
    const task = fromPartial<Task>({
      id: 1,
      title: 'Auth update',
      status: 'to-do',
      description: '**Critical** [color:red]OAuth[/color] ++token++ ~~legacy~~ refresh\n- Verify *callback* flow',
      assignees: []
    });
    expect(taskMatchesPortfolioFilters(task, { ...DEFAULT_PORTFOLIO_FILTERS, search: 'critical oauth token' })).toBe(true);
    expect(taskMatchesPortfolioFilters(task, { ...DEFAULT_PORTFOLIO_FILTERS, search: 'verify callback flow' })).toBe(true);
    expect(taskMatchesPortfolioFilters(task, { ...DEFAULT_PORTFOLIO_FILTERS, search: 'nonexistent phrase' })).toBe(false);
  });
});
