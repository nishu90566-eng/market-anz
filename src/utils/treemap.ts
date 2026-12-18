export interface TreemapInputItem<T> {
  id: string;
  value: number;
  data: T;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface TreemapNode<T> extends Rect {
  id: string;
  value: number;
  data: T;
}

export interface TreemapGroup<T> extends Rect {
  name: string;
  totalValue: number;
  items: TreemapNode<T>[];
}

function worstAspectRatio(rowValues: number[], shortSide: number, totalArea: number, sumValues: number): number {
  if (rowValues.length === 0 || shortSide <= 0 || sumValues <= 0) return Infinity;
  const rowSum = rowValues.reduce((a, b) => a + b, 0);
  const rowArea = (rowSum / sumValues) * totalArea;
  const rowLength = rowArea / shortSide;
  if (rowLength <= 0) return Infinity;

  let worst = 0;
  for (const val of rowValues) {
    const itemArea = (val / sumValues) * totalArea;
    const itemSide = itemArea / rowLength;
    if (itemSide <= 0) continue;
    const ratio = Math.max(rowLength / itemSide, itemSide / rowLength);
    if (ratio > worst) worst = ratio;
  }
  return worst;
}

export function squarify<T>(
  items: TreemapInputItem<T>[],
  bounds: Rect
): TreemapNode<T>[] {
  const positive = items
    .filter((i) => i.value > 0)
    .sort((a, b) => b.value - a.value);

  if (positive.length === 0 || bounds.width <= 1 || bounds.height <= 1) {
    return [];
  }

  const results: TreemapNode<T>[] = [];
  let remaining = [...positive];
  let rect = { ...bounds };

  while (remaining.length > 0 && rect.width > 0.5 && rect.height > 0.5) {
    const totalSum = remaining.reduce((acc, item) => acc + item.value, 0);
    const totalArea = rect.width * rect.height;
    const horizontalCut = rect.width >= rect.height;
    const shortSide = horizontalCut ? rect.height : rect.width;

    const row: TreemapInputItem<T>[] = [remaining[0]];
    let rowValues = [remaining[0].value];
    let bestWorst = worstAspectRatio(rowValues, shortSide, totalArea, totalSum);

    let idx = 1;
    while (idx < remaining.length) {
      const candidateValues = [...rowValues, remaining[idx].value];
      const candidateWorst = worstAspectRatio(candidateValues, shortSide, totalArea, totalSum);
      if (candidateWorst <= bestWorst) {
        row.push(remaining[idx]);
        rowValues = candidateValues;
        bestWorst = candidateWorst;
        idx++;
      } else {
        break;
      }
    }

    const rowSum = rowValues.reduce((a, b) => a + b, 0);
    const fraction = totalSum > 0 ? rowSum / totalSum : 0;

    if (horizontalCut) {
      const stripWidth = rect.width * fraction;
      let cursorY = rect.y;
      for (const item of row) {
        const itemHeight = rowSum > 0 ? rect.height * (item.value / rowSum) : 0;
        results.push({
          id: item.id,
          value: item.value,
          data: item.data,
          x: rect.x,
          y: cursorY,
          width: stripWidth,
          height: itemHeight,
        });
        cursorY += itemHeight;
      }
      rect = {
        x: rect.x + stripWidth,
        y: rect.y,
        width: rect.width - stripWidth,
        height: rect.height,
      };
    } else {
      const stripHeight = rect.height * fraction;
      let cursorX = rect.x;
      for (const item of row) {
        const itemWidth = rowSum > 0 ? rect.width * (item.value / rowSum) : 0;
        results.push({
          id: item.id,
          value: item.value,
          data: item.data,
          x: cursorX,
          y: rect.y,
          width: itemWidth,
          height: stripHeight,
        });
        cursorX += itemWidth;
      }
      rect = {
        x: rect.x,
        y: rect.y + stripHeight,
        width: rect.width,
        height: rect.height - stripHeight,
      };
    }

    remaining = remaining.slice(row.length);
  }

  return results;
}

export function layoutGroupedTreemap<T>(
  groups: Array<{ name: string; items: TreemapInputItem<T>[] }>,
  bounds: Rect,
  headerHeight = 22,
  gap = 4
): TreemapGroup<T>[] {
  const validGroups = groups
    .map((g) => ({
      name: g.name,
      items: g.items.filter((i) => i.value > 0),
      totalValue: g.items.reduce((acc, i) => acc + Math.max(0, i.value), 0),
    }))
    .filter((g) => g.totalValue > 0 && g.items.length > 0);

  const groupRects = squarify(
    validGroups.map((g) => ({ id: g.name, value: g.totalValue, data: g })),
    bounds
  );

  return groupRects.map((gr) => {
    const innerX = gr.x + gap / 2;
    const innerY = gr.y + gap / 2;
    const innerW = Math.max(0, gr.width - gap);
    const innerH = Math.max(0, gr.height - gap);
    const effectiveHeader = innerH > 46 && innerW > 46 ? headerHeight : 0;

    const childRects = squarify(gr.data.items, {
      x: innerX,
      y: innerY + effectiveHeader,
      width: innerW,
      height: Math.max(0, innerH - effectiveHeader),
    });

    return {
      name: gr.data.name,
      totalValue: gr.value,
      x: innerX,
      y: innerY,
      width: innerW,
      height: innerH,
      items: childRects,
    };
  });
}
