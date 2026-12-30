// @vitest-environment jsdom
import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
  MemoryRouter,
  Route,
  Routes,
  useLocation,
  useNavigate,
  type NavigateFunction,
} from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PersonChip, RunChip, LaneChip, avatarHue, initial } from '../src/components/kit/chips';
import {
  DataTable,
  nextSort,
  rowActivation,
  sortRows,
  type Column,
} from '../src/components/kit/data-table';
import { DetailDrawer } from '../src/components/kit/drawer';
import { activeFilters, FilterBar, filterValueLabel } from '../src/components/kit/filter-bar';
import { sparkPoints } from '../src/components/kit/charts';
import { drawerIdOf, useDrawer, withDrawer } from '../src/lib/drawer';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
});

let where = '';
let nav: NavigateFunction = () => undefined;
function Probe() {
  const loc = useLocation();
  const n = useNavigate();
  useEffect(() => {
    where = `${loc.pathname}${loc.search}`;
    nav = n;
  });
  return null;
}

interface Row {
  id: string;
  when: string;
  cost: number;
}
const rows: Row[] = [
  { id: 'r1', when: '2026-12-20T10:00:00.000Z', cost: 0.004 },
  { id: 'r2', when: '2026-12-20T09:00:00.000Z', cost: 0.011 },
];
const columns: Column<Row>[] = [
  { key: 'when', header: 'When', cell: (r) => r.when, sortValue: (r) => r.when },
  {
    key: 'who',
    header: 'Who',
    cell: (r) => <PersonChip id={`discord:${r.id}`} name="Morgan" />,
  },
  { key: 'cost', header: 'Cost', cell: (r) => r.cost, sortValue: (r) => r.cost, align: 'right' },
];

function RunsList() {
  const drawer = useDrawer('run');
  return (
    <>
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        rowLabel={(r) => `Run ${r.id}`}
        onOpen={(r) => {
          drawer.open(r.id);
        }}
        rowHref={(r) => `/runs/${r.id}`}
        selectedKey={drawer.openId}
        now={Date.parse('2026-12-20T12:00:00.000Z')}
        state={{ loading: false, error: null }}
        empty="Nothing"
        caption="Runs"
      />
      {drawer.openId !== null && (
        <DetailDrawer
          label={`Run ${drawer.openId}`}
          fullPageHref={`/runs/${drawer.openId}`}
          onClose={drawer.close}
        >
          <p data-testid="drawer-body">{drawer.openId}</p>
        </DetailDrawer>
      )}
    </>
  );
}

function mount(entry = '/runs') {
  act(() => {
    root.render(
      <MemoryRouter initialEntries={[entry]}>
        <Probe />
        <Routes>
          <Route path="/runs" element={<RunsList />} />
          <Route path="/runs/:id" element={<p>full page</p>} />
        </Routes>
      </MemoryRouter>,
    );
  });
}

const rowsOf = (): HTMLTableRowElement[] => [
  ...container.querySelectorAll<HTMLTableRowElement>('tbody tr[data-clickable="true"]'),
];

describe('data table rows', () => {
  it('opens the drawer when anywhere on the row is clicked, with its own URL', () => {
    mount();
    const cell = rowsOf()[1]?.querySelector('td:last-child');
    act(() => {
      cell?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(where).toBe('/runs?run=r2');
    expect(container.querySelector('[data-testid="drawer-body"]')?.textContent).toBe('r2');
    expect(rowsOf()[1]?.getAttribute('aria-selected')).toBe('true');
  });

  it('opens a focused row with Enter', () => {
    mount();
    const row = rowsOf()[0];
    expect(row?.tabIndex).toBe(0);
    expect(row?.getAttribute('aria-label')).toBe('Run r1');
    act(() => {
      row?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(where).toBe('/runs?run=r1');
  });

  it('lets a chip inside the row open its own target instead of the row', () => {
    mount();
    const chip = rowsOf()[0]?.querySelector('a');
    act(() => {
      chip?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });
    expect(where).toBe('/runs?person=discord%3Ar1');
  });

  it('opens the full page in a new tab with Cmd/Ctrl-click', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    mount();
    act(() => {
      rowsOf()[0]?.dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: true }));
    });
    expect(open).toHaveBeenCalledWith('/runs/r1', '_blank', 'noopener');
    expect(where).toBe('/runs');
    open.mockRestore();
  });

  it('decides row activation from the event', () => {
    const base = { metaKey: false, ctrlKey: false, fromControl: false };
    expect(rowActivation({ ...base, type: 'click' })).toBe('open');
    expect(rowActivation({ ...base, type: 'click', ctrlKey: true })).toBe('newtab');
    expect(rowActivation({ ...base, type: 'key', key: 'Enter' })).toBe('open');
    expect(rowActivation({ ...base, type: 'key', key: 'a' })).toBeNull();
    expect(rowActivation({ ...base, type: 'click', fromControl: true })).toBeNull();
  });

  it('sorts by a column, stable, and flips on a second click', () => {
    expect(sortRows(rows, columns, { key: 'cost', dir: 'desc' }).map((r) => r.id)).toEqual([
      'r2',
      'r1',
    ]);
    expect(sortRows(rows, columns, { key: 'who', dir: 'asc' }).map((r) => r.id)).toEqual([
      'r1',
      'r2',
    ]);
    expect(nextSort({ key: 'cost', dir: 'desc' }, 'cost')).toEqual({ key: 'cost', dir: 'asc' });
    expect(nextSort({ key: 'cost', dir: 'asc' }, 'when')).toEqual({ key: 'when', dir: 'desc' });
  });

  it('shows the empty state, and the error with a retry when nothing loaded', () => {
    const retry = vi.fn();
    act(() => {
      root.render(
        <MemoryRouter>
          <DataTable
            rows={[]}
            columns={columns}
            rowKey={(r) => r.id}
            rowLabel={(r) => r.id}
            now={0}
            state={{ loading: false, error: new Error('The server answered 502.'), onRetry: retry }}
            empty="Nothing yet"
            caption="Runs"
          />
        </MemoryRouter>,
      );
    });
    expect(container.textContent).toContain('The server answered 502.');
    act(() => {
      container.querySelector<HTMLButtonElement>('button')?.click();
    });
    expect(retry).toHaveBeenCalledOnce();
  });
});

describe('detail drawer', () => {
  it('opens from a deep link', () => {
    mount('/runs?run=r1&kind=chat');
    expect(container.querySelector('[data-testid="drawer-body"]')?.textContent).toBe('r1');
    expect(container.querySelector('aside')?.getAttribute('aria-label')).toBe('Run r1');
  });

  it('closes with Esc and keeps the other filters', () => {
    mount('/runs?run=r1&kind=chat');
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(where).toBe('/runs?kind=chat');
    expect(container.querySelector('aside')).toBeNull();
  });

  it('works with back and forward: back closes what a click opened', () => {
    mount();
    act(() => {
      rowsOf()[0]?.click();
    });
    act(() => {
      rowsOf()[1]?.click();
    });
    expect(where).toBe('/runs?run=r2');
    act(() => {
      void nav(-1);
    });
    expect(where).toBe('/runs?run=r1');
    act(() => {
      void nav(-1);
    });
    expect(where).toBe('/runs');
    expect(container.querySelector('aside')).toBeNull();
    act(() => {
      void nav(1);
    });
    expect(container.querySelector('[data-testid="drawer-body"]')?.textContent).toBe('r1');
  });

  it('links to the full page', () => {
    mount('/runs?run=r2');
    const link = [...container.querySelectorAll('a')].find((a) =>
      a.textContent.includes('Open full page'),
    );
    expect(link?.getAttribute('href')).toBe('/runs/r2');
  });

  it('builds drawer URLs from the query, keeping other keys', () => {
    expect(withDrawer('kind=chat', 'run', 'a b')).toBe('?kind=chat&run=a+b');
    expect(withDrawer('?kind=chat&run=x', 'run', null)).toBe('?kind=chat');
    expect(withDrawer('run=x', 'run', null)).toBe('');
    expect(drawerIdOf('?run=01MA', 'run')).toBe('01MA');
    expect(drawerIdOf('?run=', 'run')).toBeNull();
  });
});

describe('entity chips', () => {
  it('link people, runs and lanes by encoded ids, and show names as text', () => {
    act(() => {
      root.render(
        <MemoryRouter>
          <PersonChip id="discord:1" name="<b>Morgan</b>" />
          <RunChip runId="01MA9QX4ABCDEF" kind="chat" to="/runs?run=01MA9QX4ABCDEF" />
          <LaneChip lane="discord:ch:5" laneName="discord #general" />
          <LaneChip lane={null} laneName="discord DM with Morgan" />
        </MemoryRouter>,
      );
    });
    const links = [...container.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(links).toEqual([
      '/runs?person=discord%3A1',
      '/runs?run=01MA9QX4ABCDEF',
      '/runs?lane=discord%3Ach%3A5',
    ]);
    expect(container.textContent).toContain('<b>Morgan</b>');
    expect(container.querySelector('b')).toBeNull();
    expect(container.textContent).toContain('01MA9QX…');
    expect(container.textContent).toContain('general');
    expect(container.textContent).toContain('DM with Morgan');
  });

  it('give a person the same avatar colour and initial every time', () => {
    expect(avatarHue('Morgan')).toBe(avatarHue('Morgan'));
    expect(initial(' morgan')).toBe('M');
    expect(initial('')).toBe('?');
  });
});

describe('filter bar', () => {
  const fields = [
    {
      key: 'kind',
      label: 'Kind',
      options: [
        { value: 'chat', label: 'Chat' },
        { value: 'heartbeat', label: 'Heartbeat' },
      ],
    },
    { key: 'person', label: 'Person' },
  ];

  it('shows active filters as chips and removes one', () => {
    const change = vi.fn();
    act(() => {
      root.render(
        <FilterBar fields={fields} values={{ kind: 'chat', person: '' }} onChange={change} />,
      );
    });
    expect(container.textContent).toContain('Kind:Chat');
    act(() => {
      container.querySelector<HTMLButtonElement>('[aria-label="Remove filter Kind"]')?.click();
    });
    expect(change).toHaveBeenCalledWith('kind', '');
  });

  it('adds a filter from the menu', () => {
    const change = vi.fn();
    act(() => {
      root.render(<FilterBar fields={fields} values={{}} onChange={change} />);
    });
    const add = [...container.querySelectorAll('button')].find((b) => b.textContent === 'Filter');
    act(() => {
      add?.click();
    });
    act(() => {
      [...container.querySelectorAll('button')].find((b) => b.textContent === 'Kind')?.click();
    });
    act(() => {
      [...container.querySelectorAll('button')].find((b) => b.textContent === 'Heartbeat')?.click();
    });
    expect(change).toHaveBeenCalledWith('kind', 'heartbeat');
  });

  it('labels values by their option', () => {
    expect(filterValueLabel(fields[0] ?? { key: '', label: '' }, 'chat')).toBe('Chat');
    expect(filterValueLabel({ key: 'x', label: 'X' }, 'free')).toBe('free');
    expect(activeFilters(fields, { kind: '', person: 'Morgan' }).map((f) => f.field.key)).toEqual([
      'person',
    ]);
  });
});

describe('sparkline', () => {
  it('scales values into the box and draws a flat line without variation', () => {
    expect(sparkPoints([0, 10], 20, 10, 0)).toBe('0.0,10.0 20.0,0.0');
    expect(sparkPoints([3, 3], 20, 10, 0)).toBe('0.0,5.0 20.0,5.0');
    expect(sparkPoints([], 20, 10)).toBe('');
  });
});

describe('two drawers open at once', () => {
  it('closes only the top one on Esc, then the one under it', () => {
    const closePage = vi.fn();
    const closeTop = vi.fn();
    const render = (top: boolean): void => {
      act(() => {
        root.render(
          <MemoryRouter>
            <DetailDrawer overlay label="A person" onClose={closePage}>
              <p>page drawer</p>
            </DetailDrawer>
            {top && (
              <DetailDrawer overlay copyLink={false} label="Needs you" onClose={closeTop}>
                <p>needs you</p>
              </DetailDrawer>
            )}
          </MemoryRouter>,
        );
      });
    };
    const esc = (): void => {
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      });
    };
    render(true);
    esc();
    expect(closeTop).toHaveBeenCalledTimes(1);
    expect(closePage).not.toHaveBeenCalled();
    render(false);
    esc();
    expect(closePage).toHaveBeenCalledTimes(1);
    expect(closeTop).toHaveBeenCalledTimes(1);
  });
});
