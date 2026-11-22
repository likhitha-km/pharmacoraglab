import React, { useEffect, useRef, useState } from 'react';

// Where the soft teal wash sits for each scene (it glides between them).
const WASH = {
  molecules: ['58vw', '-34vmax'],
  research: ['-22vmax', '18vh'],
  library: ['50vw', '28vh'],
  shield: ['-18vmax', '-30vmax'],
};

/**
 * Fixed illustrated background. When the scene changes (new section or a new
 * chapter on Home) the old illustration fades out while the new one fades in,
 * and the teal wash glides to a new position. A very slow scroll-linked
 * parallax is added in CSS where scroll timelines are supported.
 */
export default function SceneBackdrop({ scene }) {
  const [layers, setLayers] = useState([{ scene, id: 0, state: 'steady' }]);
  const next = useRef(1);
  useEffect(() => {
    setLayers((prev) => {
      const current = prev[prev.length - 1];
      if (current.scene === scene) return prev;
      return [{ ...current, state: 'leaving' }, { scene, id: next.current++, state: 'entering' }];
    });
    const t = setTimeout(() => setLayers((prev) => prev.filter((l) => l.state !== 'leaving').map((l) => ({ ...l, state: 'steady' }))), 950);
    return () => clearTimeout(t);
  }, [scene]);
  const [wx, wy] = WASH[scene] || WASH.molecules;
  return (
    <div className="scene-backdrop" aria-hidden="true">
      <div className="scene-wash" style={{ '--wx': wx, '--wy': wy }} />
      <div className="scene-layers">
        {layers.map((l) => (
          <div key={l.id} className={`scene-layer ${l.state === 'entering' ? 'is-entering' : l.state === 'leaving' ? 'is-leaving' : ''}`} style={{ backgroundImage: `url('/bg/notebook-${l.scene}.svg')` }} />
        ))}
      </div>
    </div>
  );
}
