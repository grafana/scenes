import { render, screen } from '@testing-library/react';
import React from 'react';

import { StateCommittedEvent, type StateCommittedPayload } from '../../../core/events';
import { SceneObjectBase } from '../../../core/SceneObjectBase';
import { SceneComponentProps, SceneObjectState } from '../../../core/types';
import { EmbeddedScene } from '../../EmbeddedScene';
import { SceneGridItem } from './SceneGridItem';

import { DEFAULT_PANEL_SPAN } from './constants';
import { SceneGridLayout } from './SceneGridLayout';
import { SceneGridRow } from './SceneGridRow';
import * as utils from './utils';

jest.mock('react-use', () => ({
  ...jest.requireActual('react-use'),
  useMeasure: () => [() => {}, { width: 800, height: 600 }],
}));

jest.mock('./utils', () => ({
  ...jest.requireActual('./utils'),
  fitPanelsInHeight: jest.fn().mockImplementation((cells) => cells),
}));

class TestObject extends SceneObjectBase<SceneObjectState> {
  public static Component = (m: SceneComponentProps<TestObject>) => {
    return <div data-testid="test-object">TestObject</div>;
  };
}

describe('SceneGridLayout', () => {
  describe('rendering', () => {
    it('should render all grid children', async () => {
      const scene = new EmbeddedScene({
        body: new SceneGridLayout({
          children: [
            new SceneGridItem({
              x: 0,
              y: 0,
              width: 12,
              height: 5,
              isDraggable: false,
              isResizable: false,
              body: new TestObject({}),
            }),
            new SceneGridItem({
              x: 0,
              y: 5,
              width: 12,
              height: 5,
              isDraggable: false,
              isResizable: false,
              body: new TestObject({}),
            }),
          ],
          isLazy: false,
        }),
      });

      render(<scene.Component model={scene} />);

      expect(screen.queryAllByTestId('test-object')).toHaveLength(2);
    });

    it('should not render children of a collapsed row', async () => {
      const scene = new EmbeddedScene({
        body: new SceneGridLayout({
          children: [
            new SceneGridItem({
              x: 0,
              y: 0,
              width: 12,
              height: 5,
              isResizable: false,
              isDraggable: false,
              body: new TestObject({ key: 'a' }),
            }),
            new SceneGridItem({
              x: 0,
              y: 5,
              width: 12,
              height: 5,
              isResizable: false,
              isDraggable: false,
              body: new TestObject({ key: 'b' }),
            }),

            new SceneGridRow({
              title: 'Row A',
              key: 'Row A',
              isCollapsed: true,
              y: 10,
              children: [
                new SceneGridItem({
                  x: 0,
                  y: 11,
                  width: 12,
                  height: 5,
                  isResizable: false,
                  isDraggable: false,
                  body: new TestObject({ key: 'c' }),
                }),
              ],
            }),
          ],
          isLazy: false,
        }),
      });

      render(<scene.Component model={scene} />);

      expect(screen.queryAllByTestId('test-object')).toHaveLength(2);
    });

    it('should render children of an expanded row', async () => {
      const scene = new EmbeddedScene({
        body: new SceneGridLayout({
          children: [
            new SceneGridItem({
              x: 0,
              y: 0,
              width: 12,
              height: 5,
              isResizable: false,
              isDraggable: false,
              body: new TestObject({ key: 'a' }),
            }),
            new SceneGridItem({
              x: 0,
              y: 5,
              width: 12,
              height: 5,
              isResizable: false,
              isDraggable: false,
              body: new TestObject({ key: 'b' }),
            }),

            new SceneGridRow({
              title: 'Row A',
              key: 'Row A',
              isCollapsed: false,
              y: 10,
              children: [
                new SceneGridItem({
                  x: 0,
                  y: 11,
                  width: 12,
                  height: 5,
                  isResizable: false,
                  isDraggable: false,
                  body: new TestObject({ key: 'c' }),
                }),
              ],
            }),
          ],
          isLazy: false,
        }),
      });

      render(<scene.Component model={scene} />);

      expect(screen.queryAllByTestId('test-object')).toHaveLength(3);
    });

    it('should process the layout when the autofit is enabled', async () => {
      const scene = new EmbeddedScene({
        body: new SceneGridLayout({
          children: [
            new SceneGridItem({
              x: 0,
              y: 0,
              width: 12,
              height: 5,
              isResizable: false,
              isDraggable: false,
              body: new TestObject({ key: 'a' }),
            }),
            new SceneGridItem({
              x: 0,
              y: 5,
              width: 12,
              height: 5,
              isResizable: false,
              isDraggable: false,
              body: new TestObject({ key: 'b' }),
            }),
          ],
          isLazy: false,
          UNSAFE_fitPanels: true,
        }),
      });

      render(<scene.Component model={scene} />);

      expect(utils.fitPanelsInHeight).toHaveBeenCalled();
    });
  });

  describe('when moving a panel or row', () => {
    it('should update layout children placement and order ', () => {
      const layout = new SceneGridLayout({
        children: [
          new SceneGridItem({
            key: 'a',
            x: 0,
            y: 0,
            width: 1,
            height: 1,
            isResizable: false,
            isDraggable: false,
            body: new TestObject({}),
          }),
          new SceneGridItem({
            key: 'b',
            x: 1,
            y: 0,
            width: 1,
            height: 1,
            isResizable: false,
            isDraggable: false,
            body: new TestObject({}),
          }),
          new SceneGridItem({
            key: 'c',
            x: 0,
            y: 1,
            width: 1,
            height: 1,
            isResizable: false,
            isDraggable: false,
            body: new TestObject({}),
          }),
        ],
        isLazy: false,
      });
      layout.onDragStop(
        [
          { i: 'b', x: 0, y: 0, w: 1, h: 1 },
          {
            i: 'a',
            x: 0,
            y: 1,
            w: 1,
            h: 1,
          },
          {
            i: 'c',
            x: 0,
            y: 2,
            w: 1,
            h: 1,
          },
        ],
        // @ts-expect-error
        {},
        { i: 'b', x: 0, y: 0, w: 1, h: 1 },
        {},
        {},
        {}
      );

      expect(layout.state.children[0].state.key).toEqual('b');
      expect(layout.state.children[0].state.x).toEqual(0);
      expect(layout.state.children[0].state.y).toEqual(0);
      expect(layout.state.children[0].state.width).toEqual(1);
      expect(layout.state.children[0].state.height).toEqual(1);
      expect(layout.state.children[1].state.key).toEqual('a');
      expect(layout.state.children[1].state.x).toEqual(0);
      expect(layout.state.children[1].state.y).toEqual(1);
      expect(layout.state.children[1].state.width).toEqual(1);
      expect(layout.state.children[1].state.height).toEqual(1);
      expect(layout.state.children[2].state.key).toEqual('c');
      expect(layout.state.children[2].state.x).toEqual(0);
      expect(layout.state.children[2].state.y).toEqual(2);
      expect(layout.state.children[2].state.width).toEqual(1);
      expect(layout.state.children[2].state.height).toEqual(1);
    });

    it('should update row children placement and order as well', () => {
      const layout = new SceneGridLayout({
        children: [
          new SceneGridItem({
            key: 'a',
            x: 0,
            y: 0,
            width: 1,
            height: 1,
            isResizable: false,
            isDraggable: false,
            body: new TestObject({}),
          }),
          new SceneGridRow({
            title: 'Row A',
            key: 'row-a',
            isCollapsed: false,
            y: 1,
            children: [
              new SceneGridItem({
                key: 'b',
                x: 0,
                y: 2,
                width: 1,
                height: 1,
                isResizable: false,
                isDraggable: false,
                body: new TestObject({}),
              }),
            ],
          }),
        ],
        isLazy: false,
      });

      // move panel a to be the first child of the row:
      // row
      //  - a
      //  - b
      layout.onDragStop(
        [
          {
            w: 12,
            h: 8,
            x: 0,
            y: 2,
            i: 'a',
          },
          {
            w: 24,
            h: 1,
            x: 0,
            y: 0,
            i: 'row-a',
          },
          {
            w: 12,
            h: 8,
            x: 0,
            y: 10,
            i: 'b',
          },
        ],
        // @ts-expect-error
        {},
        {
          w: 12,
          h: 8,
          x: 0,
          y: 2,
          i: 'a',
        },
        {},
        {},
        {}
      );

      // after sorting by position, the row should have the children in the correct order [a,b]
      const row = layout.state.children[0] as SceneGridRow;

      expect(row.state.children[0].state.key).toEqual('a');
      expect(row.state.children[1].state.key).toEqual('b');

      // layout children should be positioned correctly
      expect(layout.state.children[0].state.key).toEqual('row-a');
      expect(layout.state.children[0].state.x).toEqual(0);
      expect(layout.state.children[0].state.y).toEqual(0);
      expect((layout.state.children[0] as SceneGridRow).state.children[0].state.key).toEqual('a');
      expect((layout.state.children[0] as SceneGridRow).state.children[0].state.x).toEqual(0);
      expect((layout.state.children[0] as SceneGridRow).state.children[0].state.y).toEqual(2);
      expect((layout.state.children[0] as SceneGridRow).state.children[1].state.key).toEqual('b');
      expect((layout.state.children[0] as SceneGridRow).state.children[1].state.x).toEqual(0);
      expect((layout.state.children[0] as SceneGridRow).state.children[1].state.y).toEqual(10);
    });

    it('should disallow dropping a row within another row and revert to initial layout', () => {
      const layout = new SceneGridLayout({
        children: [
          new SceneGridRow({
            title: 'Row B',
            key: 'row-b',
            isCollapsed: true,
            y: 0,
          }),
          new SceneGridRow({
            title: 'Row A',
            key: 'row-a',
            isCollapsed: false,
            y: 1,
            children: [
              new SceneGridItem({
                key: 'b',
                x: 0,
                y: 2,
                width: 1,
                height: 1,
                isResizable: false,
                isDraggable: false,
                body: new TestObject({}),
              }),
            ],
          }),
        ],
        isLazy: false,
      });

      // we save the initial layout here, if a state is invalid we will revert to this layout
      layout.onDragStart(
        [
          {
            w: 12,
            h: 8,
            x: 0,
            y: 0,
            i: 'row-b',
          },
          {
            w: 24,
            h: 1,
            x: 0,
            y: 1,
            i: 'row-a',
          },
          {
            w: 12,
            h: 8,
            x: 0,
            y: 2,
            i: 'b',
          },
        ],
        // @ts-expect-error
        {},
        {},
        {},
        {},
        {}
      );

      // move row-b to be the first child of the row-a:
      // row-a
      //  - row-b
      //  - b
      // this is an invalid state, we cannot have a row within another row
      layout.onDragStop(
        [
          {
            w: 12,
            h: 8,
            x: 0,
            y: 2,
            i: 'row-b',
          },
          {
            w: 24,
            h: 1,
            x: 0,
            y: 0,
            i: 'row-a',
          },
          {
            w: 12,
            h: 8,
            x: 0,
            y: 10,
            i: 'b',
          },
        ],
        // @ts-expect-error
        {},
        {
          w: 12,
          h: 8,
          x: 0,
          y: 2,
          i: 'row-b',
        },
        {},
        {},
        {}
      );

      //first call is skipped because onDragStop sets _skipOnLayoutChange
      layout.onLayoutChange([]);
      // layout argument is irrelevant because we are in an invalid state and will load the old layout in this func
      layout.onLayoutChange([]);

      // children state should be the same as in the beginning
      expect(layout.state.children[0].state.key).toEqual('row-b');
      expect(layout.state.children[0].state.y).toEqual(0);
      expect(layout.state.children[0].parent).toBeInstanceOf(SceneGridLayout);
      expect(layout.state.children[1].state.key).toEqual('row-a');
      expect(layout.state.children[1].state.y).toEqual(1);
      expect(layout.state.children[1].parent).toBeInstanceOf(SceneGridLayout);
      expect((layout.state.children[1] as SceneGridRow).state.children[0].state.key).toEqual('b');
      expect((layout.state.children[1] as SceneGridRow).state.children[0].state.y).toEqual(2);
    });

    it('should allow dropping a row around another uncollapsed row if state is valid', () => {
      const layout = new SceneGridLayout({
        children: [
          new SceneGridRow({
            title: 'Row B',
            key: 'row-b',
            isCollapsed: false,
            y: 0,
            children: [
              new SceneGridItem({
                key: 'b',
                x: 0,
                y: 1,
                width: 1,
                height: 1,
                isResizable: false,
                isDraggable: false,
                body: new TestObject({}),
              }),
            ],
          }),
          new SceneGridRow({
            title: 'Row A',
            key: 'row-a',
            isCollapsed: false,
            y: 2,
          }),
          new SceneGridRow({
            title: 'Row C',
            key: 'row-c',
            isCollapsed: true,
            y: 3,
          }),
        ],
        isLazy: false,
      });

      // we save the initial layout here, if a state is invalid we will revert to this layout
      layout.onDragStart(
        [
          {
            w: 12,
            h: 8,
            x: 0,
            y: 0,
            i: 'row-b',
          },
          {
            w: 24,
            h: 1,
            x: 0,
            y: 1,
            i: 'row-a',
          },
          {
            w: 12,
            h: 8,
            x: 0,
            y: 2,
            i: 'b',
          },
          {
            w: 24,
            h: 9,
            x: 0,
            y: 3,
            i: 'row-c',
          },
        ],
        // @ts-expect-error
        {},
        {},
        {},
        {},
        {}
      );

      // move row-c to be between 2 uncollapsed rows:
      // row-b
      //  - b
      // row-c
      // row-a
      const gridLayout = [
        {
          w: 12,
          h: 8,
          x: 0,
          y: 0,
          i: 'row-b',
        },
        {
          w: 12,
          h: 8,
          x: 0,
          y: 8,
          i: 'b',
        },
        {
          w: 24,
          h: 1,
          x: 0,
          y: 10,
          i: 'row-a',
        },
        {
          w: 24,
          h: 1,
          x: 0,
          y: 9,
          i: 'row-c',
        },
      ];

      layout.onDragStop(
        gridLayout,
        // @ts-expect-error
        {},
        {
          w: 24,
          h: 1,
          x: 0,
          y: 9,
          i: 'row-c',
        },
        {},
        {},
        {}
      );

      //first call is skipped because onDragStop sets _skipOnLayoutChange
      layout.onLayoutChange([]);
      layout.onLayoutChange(gridLayout);

      expect(layout.state.children[0].state.key).toEqual('row-b');
      expect(layout.state.children[1].state.key).toEqual('row-c');
      expect(layout.state.children[2].state.key).toEqual('row-a');
    });

    it('should allow dropping a row at the end of a dashboard, after a uncollapsed row', () => {
      const layout = new SceneGridLayout({
        children: [
          new SceneGridRow({
            title: 'Row B',
            key: 'row-b',
            isCollapsed: false,
            y: 0,
            children: [
              new SceneGridItem({
                key: 'b',
                x: 0,
                y: 1,
                width: 1,
                height: 1,
                isResizable: false,
                isDraggable: false,
                body: new TestObject({}),
              }),
            ],
          }),
          new SceneGridRow({
            title: 'Row A',
            key: 'row-a',
            isCollapsed: true,
            y: 2,
          }),
        ],
        isLazy: false,
      });

      // we save the initial layout here, if a state is invalid we will revert to this layout
      layout.onDragStart(
        [
          {
            w: 24,
            h: 1,
            x: 0,
            y: 0,
            i: 'row-a',
          },
          {
            w: 12,
            h: 8,
            x: 0,
            y: 1,
            i: 'row-b',
          },
          {
            w: 12,
            h: 8,
            x: 0,
            y: 2,
            i: 'b',
          },
        ],
        // @ts-expect-error
        {},
        {},
        {},
        {},
        {}
      );

      // move row-a to be after an uncollapsed row:
      // row-b
      //  - b
      // row-a
      const gridLayout = [
        {
          w: 12,
          h: 8,
          x: 0,
          y: 0,
          i: 'row-b',
        },
        {
          w: 12,
          h: 8,
          x: 0,
          y: 8,
          i: 'b',
        },
        {
          w: 24,
          h: 1,
          x: 0,
          y: 9,
          i: 'row-a',
        },
      ];

      layout.onDragStop(
        gridLayout,
        // @ts-expect-error
        {},
        {
          w: 24,
          h: 1,
          x: 0,
          y: 9,
          i: 'row-a',
        },
        {},
        {},
        {}
      );

      //first call is skipped because onDragStop sets _skipOnLayoutChange
      layout.onLayoutChange([]);
      layout.onLayoutChange(gridLayout);

      expect(layout.state.children[0].state.key).toEqual('row-b');
      expect(layout.state.children[1].state.key).toEqual('row-a');
    });

    it('should allow dropping a row between an uncollapsed row and a grid item that is not part of the row', () => {
      const layout = new SceneGridLayout({
        children: [
          new SceneGridRow({
            title: 'Row B',
            key: 'row-b',
            isCollapsed: false,
            y: 0,
            children: [
              new SceneGridItem({
                key: 'b',
                x: 0,
                y: 1,
                width: 1,
                height: 1,
                isResizable: false,
                isDraggable: false,
                body: new TestObject({}),
              }),
            ],
          }),
          new SceneGridItem({
            key: 'c',
            x: 0,
            y: 2,
            width: 1,
            height: 1,
            isResizable: false,
            isDraggable: false,
            body: new TestObject({}),
          }),
          new SceneGridRow({
            title: 'Row A',
            key: 'row-a',
            isCollapsed: true,
            y: 3,
          }),
        ],
        isLazy: false,
      });

      // we save the initial layout here, if a state is invalid we will revert to this layout
      layout.onDragStart(
        [
          {
            w: 12,
            h: 8,
            x: 0,
            y: 0,
            i: 'row-b',
          },
          {
            w: 12,
            h: 8,
            x: 0,
            y: 1,
            i: 'b',
          },
          {
            w: 24,
            h: 1,
            x: 0,
            y: 2,
            i: 'c',
          },
          {
            w: 24,
            h: 1,
            x: 0,
            y: 3,
            i: 'row-a',
          },
        ],
        // @ts-expect-error
        {},
        {},
        {},
        {},
        {}
      );

      // move row-a to be between an uncollapsed row with a panel and a panel that is not part of that row:
      // row-b
      //  - b
      // row-a
      // c
      const gridLayout = [
        {
          w: 12,
          h: 8,
          x: 0,
          y: 0,
          i: 'row-b',
        },
        {
          w: 12,
          h: 8,
          x: 0,
          y: 8,
          i: 'b',
        },
        {
          w: 24,
          h: 1,
          x: 0,
          y: 9,
          i: 'row-a',
        },
        {
          w: 24,
          h: 1,
          x: 0,
          y: 10,
          i: 'c',
        },
      ];

      layout.onDragStop(
        gridLayout,
        // @ts-expect-error
        {},
        {
          w: 24,
          h: 1,
          x: 0,
          y: 10,
          i: 'c',
        },
        {},
        {},
        {}
      );

      //first call is skipped because onDragStop sets _skipOnLayoutChange
      layout.onLayoutChange([]);
      layout.onLayoutChange(gridLayout);

      expect(layout.state.children[0].state.key).toEqual('row-b');
      expect(layout.state.children[1].state.key).toEqual('row-a');
      expect(layout.state.children[2].state.key).toEqual('c');
    });
  });

  describe('StateCommittedEvent (resize)', () => {
    type GridLayout = Parameters<SceneGridLayout['onResizeStop']>[0];

    function setup() {
      /**
       * |-----|
       * |  a  | a: y 0 to 8
       * |-----|
       * |  b  | b: y 8 to 16
       * |-----|
       */
      const a = new SceneGridItem({ key: 'a', x: 0, y: 0, width: 24, height: 8, body: new TestObject({}) });
      const b = new SceneGridItem({ key: 'b', x: 0, y: 8, width: 24, height: 8, body: new TestObject({}) });
      const layout = new SceneGridLayout({ children: [a, b], isLazy: false });
      const handler = jest.fn();
      layout.subscribeToEvent(StateCommittedEvent, handler);
      return { layout, handler, a, b };
    }

    function resizeStop(layout: SceneGridLayout, gridLayout: GridLayout) {
      // @ts-expect-error only the layout argument is used
      layout.onResizeStop(gridLayout, {}, gridLayout[0], {}, {}, {});
    }

    /**
     * react-grid-layout compacts the layout before calling onResizeStop, so shrinking a also
     * pulls b up. It then passes this same layout to onLayoutChange.
     */
    const shrinkA: GridLayout = [
      { i: 'a', x: 0, y: 0, w: 24, h: 4 },
      { i: 'b', x: 0, y: 4, w: 24, h: 8 },
    ];

    it('applies a resize, then supports revert() and replay() including sibling positions', () => {
      const { layout, handler, a, b } = setup();

      resizeStop(layout, shrinkA);

      expect(a.state).toMatchObject({ x: 0, y: 0, width: 24, height: 4 });
      expect(b.state).toMatchObject({ x: 0, y: 4, width: 24, height: 8 });

      expect(handler).toHaveBeenCalledTimes(1);
      const payload: StateCommittedPayload = handler.mock.calls[0][0].payload;
      expect(payload.source).toBe(layout);
      expect(payload.description).toEqual('Resize panel');

      payload.revert();

      // b has to move back as part of the undo, without waiting for react-grid-layout to reflow
      expect(a.state).toMatchObject({ x: 0, y: 0, width: 24, height: 8 });
      expect(b.state).toMatchObject({ x: 0, y: 8, width: 24, height: 8 });

      payload.replay();

      expect(a.state).toMatchObject({ x: 0, y: 0, width: 24, height: 4 });
      expect(b.state).toMatchObject({ x: 0, y: 4, width: 24, height: 8 });
    });

    it('skips the onLayoutChange react-grid-layout calls right after, as the resize applied it', () => {
      const { layout, handler, a, b } = setup();

      resizeStop(layout, shrinkA);
      layout.onLayoutChange(shrinkA);

      expect(handler).toHaveBeenCalledTimes(1);

      handler.mock.calls[0][0].payload.revert();

      expect(a.state).toMatchObject({ y: 0, height: 8 });
      expect(b.state).toMatchObject({ y: 8, height: 8 });
    });

    it('does not commit anything when nothing changed, e.g. a click on the resize handle', () => {
      const { layout, handler } = setup();

      resizeStop(layout, [
        { i: 'a', x: 0, y: 0, w: 24, h: 8 },
        { i: 'b', x: 0, y: 8, w: 24, h: 8 },
      ]);

      expect(handler).not.toHaveBeenCalled();
    });
  });

  describe('StateCommittedEvent (drag)', () => {
    function setup() {
      const layout = new SceneGridLayout({
        /**
         * |-----|
         * | a b |
         * |   c |
         * |-----|
         */
        children: [
          new SceneGridItem({ key: 'a', x: 0, y: 0, width: 1, height: 1, body: new TestObject({}) }),
          new SceneGridItem({ key: 'b', x: 1, y: 0, width: 1, height: 1, body: new TestObject({}) }),
          new SceneGridItem({ key: 'c', x: 0, y: 1, width: 1, height: 1, body: new TestObject({}) }),
        ],
        isLazy: false,
      });
      const handler = jest.fn();
      layout.subscribeToEvent(StateCommittedEvent, handler);
      return { layout, handler };
    }

    function setupRowMoves() {
      const layout = new SceneGridLayout({
        children: ['A', 'B', 'C'].map((key, index) => {
          const y = index * 2;
          const item = new SceneGridItem({ key: key.toLowerCase(), x: 0, y: y + 1, body: new TestObject({}) });
          return new SceneGridRow({ key, y, children: [item] });
        }),
        isLazy: false,
      });
      const moves: StateCommittedPayload[] = [];
      layout.subscribeToEvent(StateCommittedEvent, (event) => moves.push(event.payload));

      function drag(key: string, keys: string[]) {
        const cells = keys.map((i, y) => ({ i, x: 0, y, w: 24, h: 1 }));
        const item = cells[keys.indexOf(key)];
        // @ts-expect-error only the layout and updated item are used
        layout.onDragStop(cells, item, item);
      }

      function snapshot() {
        return layout.state.children.map((child) => ({
          key: child.state.key,
          y: child.state.y,
          children: child instanceof SceneGridRow ? child.state.children.map(({ state }) => [state.key, state.y]) : [],
        }));
      }

      function row(key: string) {
        return layout.state.children.find((child) => child.state.key === key) as SceneGridRow;
      }

      return { layout, moves, drag, row, snapshot };
    }

    it('keeps a row rename made between undo and redo', () => {
      const { moves, drag, row } = setupRowMoves();
      drag('a', ['A', 'B', 'b', 'a', 'C', 'c']);
      moves[0].revert();
      row('B').setState({ title: 'Renamed', isCollapsible: false });
      moves[0].replay();
      expect(row('B').state).toMatchObject({ title: 'Renamed', isCollapsible: false });

      row('B').setState({ title: 'Updated' });
      moves[0].revert();
      expect(row('B').state.title).toBe('Updated');
    });

    it('copies live behaviors on redo while keeping each row as the owner of its own behavior', () => {
      const { moves, drag, row } = setupRowMoves();
      const before = row('B');
      drag('a', ['A', 'B', 'b', 'a', 'C', 'c']);
      const after = row('B');
      moves[0].revert();
      const repeat = new TestObject({ key: 'repeat' });
      const callback = jest.fn();
      before.setState({ $behaviors: [repeat, callback] });
      moves[0].replay();

      expect(row('B')).toBe(after);
      const [copy, stateless] = after.state.$behaviors!;
      expect(copy).toBeInstanceOf(TestObject);
      expect(copy).not.toBe(repeat);
      expect((copy as TestObject).state.key).toBe('repeat');
      expect((copy as TestObject).parent).toBe(after);
      expect(repeat.parent).toBe(before);
      expect(stateless).toBe(callback);
    });

    it('keeps behavior replacement on undo and removal on redo', () => {
      const { moves, drag, row } = setupRowMoves();
      const before = row('B');
      before.setState({ $behaviors: [jest.fn()] });
      drag('a', ['A', 'B', 'b', 'a', 'C', 'c']);
      const replacement = jest.fn();
      row('B').setState({ $behaviors: [replacement] });
      moves[0].revert();
      expect(row('B')).toBe(before);
      expect(before.state.$behaviors).toEqual([replacement]);

      before.setState({ $behaviors: undefined });
      moves[0].replay();
      expect(row('B').state.$behaviors).toBeUndefined();
    });

    it.each(['C-new', 'C-old'])('keeps the live repeat instance %s between undo and redo', (key) => {
      const { layout, moves, drag } = setupRowMoves();
      const removed = new SceneGridRow({ key: 'C-old', repeatSourceKey: 'C', y: 6, children: [] });
      layout.setState({ children: [...layout.state.children, removed] });
      drag('a', ['A', 'B', 'b', 'a', 'C', 'c', 'C-old']);
      moves[0].revert();
      const clone = new SceneGridRow({ key, repeatSourceKey: 'C', y: 8, children: [] });
      layout.setState({ children: layout.state.children.map((child) => (child === removed ? clone : child)) });
      moves[0].replay();
      expect(layout.state.children).toContain(clone);
      expect(layout.state.children).not.toContain(removed);

      moves[0].revert();
      expect(layout.state.children).toContain(clone);
      expect(layout.state.children).not.toContain(removed);
    });

    it.each(['A', 'B'])('keeps row %s collapsed when redoing a panel move', (key) => {
      const { layout, moves, drag, row } = setupRowMoves();
      drag('a', ['A', 'B', 'b', 'a', 'C', 'c']);
      const moved = row(key);
      moves[0].revert();
      layout.toggleRow(row(key));
      expect(moves).toHaveLength(1);
      moves[0].replay();
      expect(row(key)).toBe(moved);
      expect(row(key).state.isCollapsed).toBe(true);
    });

    it('keeps a row collapse on undo and a later expansion on redo', () => {
      const { layout, moves, drag, row } = setupRowMoves();
      drag('a', ['A', 'B', 'b', 'a', 'C', 'c']);
      layout.toggleRow(row('B'));
      moves[0].revert();
      expect(row('B').state.isCollapsed).toBe(true);
      layout.toggleRow(row('B'));
      moves[0].replay();
      expect(row('B').state.isCollapsed).toBe(false);
    });

    it.each([
      { scenario: 'two moves into the same row', panel: 'c', order: ['A', 'B', 'b', 'a', 'c', 'C'] },
      { scenario: 'moving a sibling out to the grid', panel: 'b', order: ['b', 'A', 'B', 'a', 'C', 'c'] },
    ])('restores each layout after undo and redo of $scenario', ({ panel, order }) => {
      const { moves, drag, snapshot } = setupRowMoves();
      const before = snapshot();
      drag('a', ['A', 'B', 'b', 'a', 'C', 'c']);
      const afterFirst = snapshot();
      drag(panel, order);
      const afterSecond = snapshot();

      expect(moves).toHaveLength(2);
      moves[1].revert();
      expect(snapshot()).toEqual(afterFirst);
      moves[0].revert();
      expect(snapshot()).toEqual(before);
      moves[0].replay();
      expect(snapshot()).toEqual(afterFirst);
      moves[1].replay();
      expect(snapshot()).toEqual(afterSecond);
    });

    const dragStopArgs: Parameters<SceneGridLayout['onDragStop']> = [
      [
        { i: 'b', x: 0, y: 0, w: 1, h: 1 },
        { i: 'a', x: 0, y: 1, w: 1, h: 1 },
        { i: 'c', x: 0, y: 2, w: 1, h: 1 },
      ],
      // @ts-expect-error
      {},
      /** drag b over a **/
      { i: 'b', x: 0, y: 0, w: 1, h: 1 },
      // @ts-expect-error
      {},
      // @ts-expect-error
      {},
      // @ts-expect-error
      {},
    ];

    it('applies a drag, then supports revert() and replay() with the exact positions', () => {
      const { layout, handler } = setup();

      expect(layout.state.children.map((c) => c.state.key)).toEqual(['a', 'b', 'c']);

      layout.onDragStop(...dragStopArgs);

      expect(layout.state.children.map((c) => c.state.key)).toEqual(['b', 'a', 'c']);
      let b = layout.state.children[0];
      let a = layout.state.children[1];
      expect(b.state.x).toEqual(0);
      expect(b.state.y).toEqual(0);
      expect(a.state.x).toEqual(0);
      expect(a.state.y).toEqual(1); // shifted down

      expect(handler).toHaveBeenCalledTimes(1);
      const payload: StateCommittedPayload = handler.mock.calls[0][0].payload;
      expect(payload.source).toBe(layout);
      expect(payload.description).toEqual('Move panel');

      payload.revert();

      expect(layout.state.children.map((c) => c.state.key)).toEqual(['a', 'b', 'c']);
      a = layout.state.children[0];
      b = layout.state.children[1];
      expect(a.state.x).toEqual(0);
      expect(a.state.y).toEqual(0);
      expect(b.state.x).toEqual(1);
      expect(b.state.y).toEqual(0);

      payload.replay();

      expect(layout.state.children.map((c) => c.state.key)).toEqual(['b', 'a', 'c']);
      b = layout.state.children[0];
      a = layout.state.children[1];
      expect(b.state.x).toEqual(0);
      expect(b.state.y).toEqual(0);
      expect(a.state.x).toEqual(0);
      expect(a.state.y).toEqual(1);
    });
  });

  describe('when using rows', () => {
    it('should update objects relations when moving object out of a row', () => {
      const rowAChild1 = new SceneGridItem({
        x: 0,
        y: 1,
        width: 1,
        height: 1,
        isResizable: false,
        isDraggable: false,
        body: new TestObject({ key: 'row-a-child1' }),
      });
      const rowAChild2 = new SceneGridItem({
        x: 1,
        y: 1,
        width: 1,
        height: 1,
        isResizable: false,
        isDraggable: false,
        body: new TestObject({ key: 'row-a-child2' }),
      });

      const sourceRow = new SceneGridRow({
        title: 'Row A',
        key: 'row-a',
        y: 0,
        children: [rowAChild1, rowAChild2],
      });

      const layout = new SceneGridLayout({
        children: [sourceRow],
        isLazy: false,
      });

      const updatedLayout = layout.moveChildTo(rowAChild1, layout);

      expect(updatedLayout.length).toEqual(2);

      // the source row should be cloned and with children updated
      expect(updatedLayout[0].state.key).toEqual(sourceRow.state.key);
      expect(updatedLayout[0]).not.toEqual(sourceRow);
      expect((updatedLayout[0] as SceneGridRow).state.children.length).toEqual(1);
      expect((updatedLayout[0] as SceneGridRow).state.children).not.toContain(rowAChild1);

      // the moved child should be cloned in the root
      expect(updatedLayout[1].state.key).toEqual(rowAChild1.state.key);
      expect(updatedLayout[1]).not.toEqual(rowAChild1);
    });
    it('should update objects relations when moving objects between rows', () => {
      const rowAChild1 = new SceneGridItem({
        x: 0,
        y: 0,
        width: 1,
        height: 1,
        isResizable: false,
        isDraggable: false,
        key: 'row-a-child1',
        body: new TestObject({}),
      });
      const rowAChild2 = new SceneGridItem({
        x: 1,
        y: 0,
        width: 1,
        height: 1,
        isResizable: false,
        isDraggable: false,
        key: 'row-a-child2',
        body: new TestObject({}),
      });

      const sourceRow = new SceneGridRow({
        title: 'Row A',
        key: 'row-a',
        children: [rowAChild1, rowAChild2],
      });

      const targetRow = new SceneGridRow({
        title: 'Row B',
        key: 'row-b',
        children: [],
      });

      const panelOutsideARow = new SceneGridItem({
        x: 0,
        y: 0,
        width: 1,
        height: 1,
        isResizable: false,
        isDraggable: false,
        key: 'a',
        body: new TestObject({}),
      });
      const layout = new SceneGridLayout({
        children: [panelOutsideARow, sourceRow, targetRow],
        isLazy: false,
      });

      const updatedLayout = layout.moveChildTo(rowAChild1, targetRow);

      expect(updatedLayout[0]).toEqual(panelOutsideARow);

      // the source row should be cloned and with children updated
      expect(updatedLayout[1].state.key).toEqual(sourceRow.state.key);
      expect(updatedLayout[1]).not.toEqual(sourceRow);
      expect((updatedLayout[1] as SceneGridRow).state.children.length).toEqual(1);

      // the target row should be cloned and with children updated
      expect(updatedLayout[2].state.key).toEqual(targetRow.state.key);
      expect(updatedLayout[2]).not.toEqual(targetRow);
      expect((updatedLayout[2] as SceneGridRow).state.children.length).toEqual(1);

      // the moved object should be cloned and added to the target row
      const movedObject = (updatedLayout[2] as SceneGridRow).state.children[0];
      expect(movedObject.state.key).toEqual('row-a-child1');
      expect(movedObject).not.toEqual(rowAChild1);
    });

    it('should update position of objects when row is expanded', () => {
      const rowAChild1 = new SceneGridItem({
        x: 0,
        // deliberately set higher than the row
        y: 10,
        width: 1,
        height: 1,
        isResizable: false,
        isDraggable: false,
        body: new TestObject({ key: 'row-a-child1' }),
      });

      const rowAChild2 = new SceneGridItem({
        x: 1,
        y: 10,
        width: 1,
        height: 1,
        isResizable: false,
        isDraggable: false,
        body: new TestObject({ key: 'row-a-child2' }),
      });

      const rowA = new SceneGridRow({
        title: 'Row A',
        key: 'row-a',
        children: [rowAChild1, rowAChild2],
        y: 0,
        isCollapsed: true,
      });

      const panelOutsideARow = new SceneGridItem({
        x: 0,
        y: 1,
        width: 1,
        height: 1,
        isResizable: false,
        isDraggable: false,
        body: new TestObject({ key: 'outsider' }),
      });

      const rowBChild1 = new SceneGridItem({
        x: 0,
        y: 3,
        width: 1,
        height: 1,
        isResizable: false,
        isDraggable: false,
        body: new TestObject({ key: 'row-b-child1' }),
      });

      const rowB = new SceneGridRow({
        title: 'Row B',
        key: 'row-b',
        children: [rowBChild1],
        y: 2,
        isCollapsed: false,
      });

      const layout = new SceneGridLayout({
        children: [rowA, panelOutsideARow, rowB],
        isLazy: false,
      });

      layout.toggleRow(rowA);

      // should correct rowA children y position
      expect(rowAChild1.state!.y).toEqual(1);
      expect(rowAChild2.state!.y).toEqual(1);

      expect(panelOutsideARow.state!.y).toEqual(2);
      expect(rowB.state!.y).toEqual(3);
      expect(rowBChild1.state!.y).toEqual(4);
    });
  });

  describe('float gridPos handling', () => {
    it('should preserve float values without rounding', () => {
      const layout = new SceneGridLayout({
        children: [
          new SceneGridItem({
            key: 'float-panel',
            x: 2.3,
            y: 1.7,
            width: 4.8,
            height: 6.5,
            isDraggable: false,
            isResizable: false,
            body: new TestObject({}),
          }),
        ],
        isLazy: false,
      });

      const gridLayout = layout.buildGridLayout(800, 600);

      expect(gridLayout[0].x).toBe(2.3);
      expect(gridLayout[0].y).toBe(1.7);
      expect(gridLayout[0].w).toBe(4.8);
      expect(gridLayout[0].h).toBe(6.5);
    });

    it('should default to DEFAULT_PANEL_SPAN for non-finite values and 0 for undefined position', () => {
      const layoutWithNaN = new SceneGridLayout({
        children: [
          new SceneGridItem({
            key: 'invalid',
            x: NaN,
            y: Infinity,
            width: NaN,
            height: Infinity,
            isDraggable: false,
            isResizable: false,
            body: new TestObject({}),
          }),
        ],
        isLazy: false,
      });

      const gridLayout = layoutWithNaN.buildGridLayout(800, 600);

      expect(gridLayout[0].x).toBe(0);
      expect(gridLayout[0].y).toBe(0);
      expect(gridLayout[0].w).toBe(DEFAULT_PANEL_SPAN);
      expect(gridLayout[0].h).toBe(DEFAULT_PANEL_SPAN);
    });
  });
});
