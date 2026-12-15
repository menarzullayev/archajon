import { Canvas } from '@react-three/fiber';
import { BAUBLE_COLORS, placeBaubles, type Ornament } from './layout.ts';

/** Stylised tree: three stacked cones, a gold star and the ornaments from the API. Lazy-loaded (three.js is the heavy part). */
export default function TreeScene({ ornaments }: { ornaments: readonly Ornament[] }) {
  const baubles = placeBaubles(ornaments);
  return (
    <Canvas camera={{ position: [0, 1.9, 5.2], fov: 38 }} dpr={[1, 2]} aria-hidden>
      <ambientLight intensity={0.9} />
      <pointLight position={[2, 4, 3]} intensity={30} />
      {[0, 1, 2].map((i) => (
        <mesh key={i} position={[0, 0.9 + i * 0.85, 0]}>
          <coneGeometry args={[1.35 - i * 0.32, 1.5, 24]} />
          <meshStandardMaterial color="#157670" flatShading />
        </mesh>
      ))}
      <mesh position={[0, 0.1, 0]}><cylinderGeometry args={[0.16, 0.2, 0.4, 12]} /><meshStandardMaterial color="#1C5753" /></mesh>
      <mesh position={[0, 3.55, 0]}><octahedronGeometry args={[0.2]} /><meshStandardMaterial color={BAUBLE_COLORS[0]} emissive={BAUBLE_COLORS[0]} emissiveIntensity={0.9} /></mesh>
      {baubles.map((b, i) => (
        <mesh key={i} position={[b.x, b.y, b.z]}><sphereGeometry args={[0.11, 16, 16]} /><meshStandardMaterial color={b.color} metalness={0.3} roughness={0.35} /></mesh>
      ))}
    </Canvas>
  );
}
