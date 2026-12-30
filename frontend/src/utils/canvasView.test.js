import test from 'node:test';
import assert from 'node:assert/strict';
import { keepCenter } from './canvasView.js';

test('表示領域が広がっても狭まっても、中央に見えている場所は中央のまま', () => {
    const scale = 40;
    const view = { x: 100, y: 60 };
    const small = { width: 600, height: 500 };
    const centerOf = (v, size) => ({ x: (size.width / 2 - v.x) / scale, y: (size.height / 2 - v.y) / scale });

    for (const next of [{ width: 1200, height: 740 }, { width: 380, height: 220 }, { width: 600, height: 740 }]) {
        assert.deepEqual(centerOf(keepCenter(view, small, next), next), centerOf(view, small));
    }
});

test('大きさを変えて元に戻すと、表示位置も元に戻る', () => {
    const view = { x: 100, y: 60 };
    const small = { width: 601, height: 500 };
    const large = { width: 1200, height: 741 };
    assert.deepEqual(keepCenter(keepCenter(view, small, large), large, small), view);
});
