(function (root) {
  'use strict';
  const field = Object.freeze({ halfWidth: 5.5, halfHeight: 2.5, receiverRadius: 0.06 });
  const chambers = [
    { operators: ['Stretch', 'Shear'], cores: [{ x: 1, y: 0 }, { x: 0, y: 1 }],
      receivers: [{ x: 1.5, y: 0 }, { x: 1.125, y: 1 }] },
    { operators: ['Stretch', 'Shear'], cores: [{ x: -1, y: 1 }, { x: 0.5, y: -1 }],
      receivers: [{ x: -1.125, y: 1 }, { x: 0, y: -1 }] },
    { operators: ['Stretch', 'Shear'], cores: [{ x: 1, y: 1 }, { x: -0.5, y: 1 }],
      receivers: [{ x: 3.9375, y: 1 }, { x: 0.5625, y: 1 }] },
    { operators: ['Stretch', 'Shear'], cores: [{ x: 2, y: -0.5 }, { x: 0, y: 1 }],
      receivers: [{ x: 3.09375, y: -0.5 }, { x: 2.8125, y: 1 }] },
    { operators: ['Stretch', 'Shear'], cores: [{ x: 1, y: 0.5 }, { x: -1, y: 1 }],
      receivers: [{ x: 3.46875, y: 0.5 }, { x: 0.1875, y: 1 }] },
    { operators: ['Stretch', 'Shear'], cores: [{ x: 1, y: -1 }, { x: 0, y: 1 }, { x: -1, y: 1 }],
      receivers: [{ x: 0.375, y: -1 }, { x: 1.875, y: 1 }, { x: -0.375, y: 1 }] },
    { operators: ['Stretch', 'Shear'], cores: [{ x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 1 }],
      receivers: [{ x: 3.375, y: 0 }, { x: 4.21875, y: 1 }, { x: 0.84375, y: 1 }] },
    { operators: ['Stretch', 'Shear'], cores: [{ x: 0.5, y: 1 }, { x: 0.5, y: -1 }],
      receivers: [{ x: 2.25, y: 1 }, { x: 0, y: -1 }] },
    { operators: ['Stretch', 'Shear'], cores: [{ x: -3, y: 1 }, { x: -3, y: 2 }],
      receivers: [{ x: -4.3125, y: 1 }, { x: -1.875, y: 2 }] },
    { operators: ['Stretch', 'Shear'], cores: [{ x: -2.25, y: 1 }, { x: 1, y: 0 }],
      receivers: [{ x: -1.5, y: 1 }, { x: 1.5, y: 0 }] },
    { operators: ['Stretch', 'Shear'], cores: [{ x: -0.25, y: 1 }, { x: 0, y: 1 }, { x: 0.25, y: 1 }],
      receivers: [{ x: 2.34375, y: 1 }, { x: 3.1875, y: 1 }, { x: 4.03125, y: 1 }] }
  ];
  // Authoring data stays fixed while cores move. Index pairs each core with its receiver.
  for (const chamber of chambers) {
    for (const point of [...chamber.cores, ...chamber.receivers]) Object.freeze(point);
    Object.freeze(chamber.cores); Object.freeze(chamber.receivers);
    Object.freeze(chamber.operators); Object.freeze(chamber);
  }
  // Optional return routes reuse the chamber's starting formation, but change the goal.
  // `core` is the index of the matching shape; relays must be landed on in listed order.
  const routes = Object.freeze([
    { chamber: 1, title: '初次接力', targets: [0.75, -1.5], relays: [{ core: 0, x: -1.5 }] },
    { chamber: 5, title: '交錯接力', targets: [-1.125, 3.375, 1.125], relays: [{ core: 1, x: 1.125 }, { core: 2, x: 0.375 }] },
    { chamber: 8, title: '貼邊接力', targets: [-2.8125, 4.5], relays: [{ core: 1, x: 0 }, { core: 0, x: -5.0625 }] }
  ].map(({ chamber, title, targets, relays }) => {
    const { cores, operators } = chambers[chamber];
    return Object.freeze({ chamber, title, cores, operators,
      receivers: Object.freeze(targets.map((x, i) => Object.freeze({ x, y: cores[i].y }))),
      relays: Object.freeze(relays.map(({ core, x }) => Object.freeze({ core, x, y: cores[core].y })))
    });
  }));
  const api = { field, chambers: Object.freeze(chambers), routes };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.P001Chambers = api;
})(globalThis);
