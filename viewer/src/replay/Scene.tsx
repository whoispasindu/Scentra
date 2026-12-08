import { Line } from "@react-three/drei";
import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { Line2 } from "three-stdlib";
import type { WarehouseMeta } from "../data";
import { binColor, slotAt, slotCount, xDispatch } from "../lib/layout";
import { moveProgress, rushTimes, WALK_RATE } from "./script";
import type { Engine, Layout } from "./engine";
import { picksDone, pointAt, walkedPath, type Point } from "./walk";

export const ROUTE_COLOR = "#eb6834";
export const PARTNER_COLOR = "#8a8d94";
const ROUTE_HEIGHT = 2.75;
const PIN_HEIGHT = 3.6;

export function centreOf(w: WarehouseMeta): number {
  return ((w.aisles - 1) * w.aisle_pitch) / 2;
}

export function slotPosition(w: WarehouseMeta, s: number): THREE.Vector3 {
  const slot = slotAt(w, s);
  const offset = w.sides === 2 ? (slot.side === 1 ? 0.62 : -0.62) : 0;
  return new THREE.Vector3(slot.x - centreOf(w) + offset, 0.3 + slot.level * 0.6, -slot.y);
}

function flat(w: WarehouseMeta, points: Point[], height = ROUTE_HEIGHT): number[] {
  const centre = centreOf(w);
  return points.flatMap(([x, y]) => [x - centre, height, -y]);
}

export function Racks({
  w,
  bins,
  fade,
  onHover,
}: {
  w: WarehouseMeta;
  bins: string;
  fade: number;
  onHover: (h: { slot: number; x: number; y: number } | null) => void;
}) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const count = slotCount(w);
  const colours = useRef<{ from: Float32Array; to: Float32Array; start: number } | null>(null);

  useLayoutEffect(() => {
    const instances = mesh.current;
    if (!instances) return;
    const matrix = new THREE.Matrix4();
    for (let s = 0; s < count; s++) {
      instances.setMatrixAt(s, matrix.setPosition(slotPosition(w, s)));
    }
    instances.instanceMatrix.needsUpdate = true;
  }, [w, count]);

  useEffect(() => {
    const instances = mesh.current;
    if (!instances) return;
    const color = new THREE.Color();
    const to = new Float32Array(count * 3);
    for (let s = 0; s < count; s++) color.set(binColor(bins[s] ?? "-")).toArray(to, s * 3);
    const previous = colours.current;
    const from = previous ? current(previous, performance.now(), fade) : to.slice();
    colours.current = { from, to, start: performance.now() };
    if (!instances.instanceColor) {
      for (let s = 0; s < count; s++) instances.setColorAt(s, color.fromArray(to, s * 3));
    }
  }, [bins, count, fade]);

  useFrame(() => {
    const instances = mesh.current;
    const state = colours.current;
    if (!instances?.instanceColor || !state) return;
    const now = performance.now();
    if (now - state.start > fade + 50) return;
    instances.instanceColor.array.set(current(state, now, fade));
    instances.instanceColor.needsUpdate = true;
  });

  return (
    <instancedMesh
      ref={mesh}
      args={[undefined, undefined, count]}
      onPointerMove={(event: ThreeEvent<PointerEvent>) => {
        event.stopPropagation();
        if (event.instanceId === undefined) return;
        onHover({
          slot: event.instanceId,
          x: event.nativeEvent.offsetX,
          y: event.nativeEvent.offsetY,
        });
      }}
      onPointerOut={() => onHover(null)}
    >
      <boxGeometry args={[0.95, 0.5, 1.08]} />
      <meshLambertMaterial />
    </instancedMesh>
  );
}

function current(
  state: { from: Float32Array; to: Float32Array; start: number },
  now: number,
  fade: number,
): Float32Array {
  const t = fade <= 0 ? 1 : Math.min(1, (now - state.start) / fade);
  const eased = t * t * (3 - 2 * t);
  const out = new Float32Array(state.to.length);
  for (let i = 0; i < out.length; i++)
    out[i] = state.from[i] + (state.to[i] - state.from[i]) * eased;
  return out;
}

export function Floor({ w }: { w: WarehouseMeta }) {
  const centre = centreOf(w);
  const width = w.aisles * w.aisle_pitch + 10;
  const depth = w.bays * w.bay_width;
  const uprights = useMemo(() => {
    const result: number[] = [];
    for (let a = 0; a < w.aisles; a++)
      for (const side of w.sides === 2 ? [-1, 1] : [1])
        result.push(a * w.aisle_pitch - centre + side * 1.12);
    return result;
  }, [w, centre]);
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} position={[0, -0.01, -depth / 2 + 2]}>
        <planeGeometry args={[width, depth + 12]} />
        <meshLambertMaterial color="#f3f3f1" />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[xDispatch(w) - centre, 0.01, 4.2]}>
        <planeGeometry args={[14, 2.6]} />
        <meshLambertMaterial color="#9aa3ad" />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.02, 1.6]}>
        <planeGeometry args={[width - 6, 0.12]} />
        <meshBasicMaterial color="#d2d1cc" />
      </mesh>
      {uprights.map((x, i) => (
        <mesh key={i} position={[x, 1.2, -depth / 2]}>
          <boxGeometry args={[0.06, 2.5, depth + 0.4]} />
          <meshLambertMaterial color="#b9b8b2" />
        </mesh>
      ))}
    </group>
  );
}

export function DispatchTag({
  w,
  tag,
}: {
  w: WarehouseMeta;
  tag: React.RefObject<HTMLElement | null>;
}) {
  const camera = useThree((state) => state.camera);
  const size = useThree((state) => state.size);
  const point = useMemo(() => new THREE.Vector3(), []);
  useFrame(() => {
    const element = tag.current;
    if (!element) return;
    point.set(xDispatch(w) - centreOf(w), 0, 7).project(camera);
    element.style.setProperty("left", `${((point.x + 1) / 2) * size.width}px`);
    element.style.setProperty("top", `${((1 - point.y) / 2) * size.height}px`);
  });
  return null;
}

const PLACEHOLDER: [number, number, number][] = [
  [0, -50, 0],
  [0, -50, 0.01],
];

export function WalkLayer({ engine, layout }: { engine: Engine; layout: Layout }) {
  const { w, orders } = engine;
  const planned = useRef<Line2>(null);
  const walked = useRef<Line2>(null);
  const pin = useRef<THREE.Group>(null);
  const picks = useRef<THREE.InstancedMesh>(null);
  const shown = useRef<number>(-1);
  const capacity = useMemo(
    () => roomFor(Math.max(1, ...orders.map((o) => o.static.length))),
    [orders],
  );

  useFrame(() => {
    const here = engine.locate();
    const active = here?.segment.kind === "order" ? here : null;
    const visible = Boolean(active);
    for (const object of [planned.current, walked.current, pin.current, picks.current])
      if (object) object.visible = visible;
    if (!active || active.segment.kind !== "order") {
      shown.current = -1;
      return;
    }
    const order = active.segment.order;
    const plan = engine.plan(order, layout);
    if (shown.current !== order) {
      shown.current = order;
      planned.current?.geometry.setPositions(flat(w, plan.path));
    }
    const distance = Math.min(plan.length, active.local * WALK_RATE);
    walked.current?.geometry.setPositions(flat(w, walkedPath(plan, distance), ROUTE_HEIGHT + 0.02));
    const [x, y] = pointAt(plan, distance);
    pin.current?.position.set(x - centreOf(w), 0, -y);
    const mesh = picks.current;
    if (!mesh) return;
    const slots = orders[order][layout];
    const done = picksDone(plan, distance);
    const matrix = new THREE.Matrix4();
    for (let k = 0; k < done; k++) {
      const stop = plan.stops[k];
      const age = (distance - stop.at) / WALK_RATE;
      const pulse = age < 0.35 ? 1.9 - (age / 0.35) * 0.7 : 1.2;
      const position = slotPosition(w, slots[stop.line]);
      matrix.makeScale(pulse, pulse, pulse).setPosition(position);
      mesh.setMatrixAt(k, matrix);
    }
    mesh.count = done;
    mesh.instanceMatrix.needsUpdate = true;
  });

  return (
    <group>
      <Line
        ref={planned}
        points={PLACEHOLDER}
        color={ROUTE_COLOR}
        lineWidth={2}
        transparent
        opacity={0.3}
      />
      <Line ref={walked} points={PLACEHOLDER} color={ROUTE_COLOR} lineWidth={4} />
      <group ref={pin}>
        <mesh position={[0, PIN_HEIGHT / 2, 0]}>
          <cylinderGeometry args={[0.09, 0.09, PIN_HEIGHT, 8]} />
          <meshBasicMaterial color={ROUTE_COLOR} />
        </mesh>
        <mesh position={[0, PIN_HEIGHT, 0]}>
          <sphereGeometry args={[0.95, 20, 14]} />
          <meshBasicMaterial color={ROUTE_COLOR} />
        </mesh>
        <mesh position={[0, PIN_HEIGHT, 0]}>
          <sphereGeometry args={[1.5, 20, 14]} />
          <meshBasicMaterial color={ROUTE_COLOR} transparent opacity={0.22} depthWrite={false} />
        </mesh>
      </group>
      <instancedMesh
        key={capacity}
        ref={picks}
        args={[undefined, undefined, capacity]}
        visible={false}
      >
        <boxGeometry args={[0.95, 0.5, 1.08]} />
        <meshBasicMaterial color={ROUTE_COLOR} />
      </instancedMesh>
    </group>
  );
}

export function RushLayer({ engine, layout }: { engine: Engine; layout: Layout }) {
  const { w, orders, script } = engine;
  const mesh = useRef<THREE.InstancedMesh>(null);
  const rush = useMemo(() => {
    const segment = script.segments.find((s) => s.kind === "rush");
    if (!segment || segment.kind !== "rush") return null;
    const times = rushTimes(orders, segment.from, segment.to, segment.duration);
    const positions: THREE.Vector3[] = [];
    const at: number[] = [];
    orders.slice(segment.from, segment.to).forEach((order, k) => {
      for (const slot of order[layout]) {
        positions.push(slotPosition(w, slot));
        at.push(times[k]);
      }
    });
    return { segment, positions, at };
  }, [w, orders, script, layout]);

  useFrame(() => {
    const instances = mesh.current;
    if (!instances || !rush) return;
    const here = engine.locate();
    const local = here?.segment === rush.segment ? here.local : -1;
    instances.visible = local >= 0;
    if (local < 0) return;
    const matrix = new THREE.Matrix4();
    const glow = rush.segment.glow;
    rush.positions.forEach((position, i) => {
      const size = flashSize((local - rush.at[i]) / glow);
      matrix.makeScale(size, size, size).setPosition(position);
      instances.setMatrixAt(i, matrix);
    });
    instances.count = rush.positions.length;
    instances.instanceMatrix.needsUpdate = true;
  });

  if (!rush || !rush.positions.length) return null;
  const capacity = roomFor(rush.positions.length);
  return (
    <instancedMesh
      key={capacity}
      ref={mesh}
      args={[undefined, undefined, capacity]}
      visible={false}
    >
      <boxGeometry args={[0.95, 0.5, 1.08]} />
      <meshBasicMaterial color={ROUTE_COLOR} />
    </instancedMesh>
  );
}

export function roomFor(count: number): number {
  return 2 ** Math.ceil(Math.log2(Math.max(16, count)));
}

export function flashSize(progress: number): number {
  if (progress < 0 || progress >= 1) return 0;
  if (progress < 0.2) return 1 + (progress / 0.2) * 0.5;
  const t = (progress - 0.2) / 0.8;
  return 1.5 - t * t * (3 - 2 * t) * 0.6;
}

function arc(from: THREE.Vector3, to: THREE.Vector3, t: number, lift: number): THREE.Vector3 {
  const point = from.clone().lerp(to, t);
  point.y += Math.sin(Math.PI * t) * lift;
  return point;
}

export function NightLayer({ engine }: { engine: Engine }) {
  const { w, moves } = engine;
  const group = useRef<THREE.Group>(null);
  const cartons = useRef<(THREE.Mesh | null)[]>([]);
  const paths = useMemo(
    () =>
      moves.map((move) => {
        const from = slotPosition(w, move.from_slot);
        const to = slotPosition(w, move.to_slot);
        const lift = 3 + from.distanceTo(to) * 0.12;
        const points = Array.from({ length: 33 }, (_, i) => arc(from, to, i / 32, lift));
        return { from, to, lift, points, swap: move.partner_sku !== null };
      }),
    [w, moves],
  );

  useFrame(() => {
    const here = engine.locate();
    const night = here?.segment.kind === "night" ? here : null;
    if (group.current) group.current.visible = Boolean(night);
    if (!night || night.segment.kind !== "night") return;
    paths.forEach((path, i) => {
      const t = moveProgress(
        night.segment as Extract<typeof night.segment, { kind: "night" }>,
        night.local,
        i,
      );
      const hot = cartons.current[2 * i];
      const back = cartons.current[2 * i + 1];
      const flying = t > 0 && t < 1;
      if (hot) {
        hot.visible = t > 0;
        hot.position.copy(arc(path.from, path.to, t, path.lift));
        hot.scale.setScalar(flying ? 1.6 : 1.25);
      }
      if (back) {
        back.visible = path.swap && t > 0;
        back.position.copy(arc(path.to, path.from, t, path.lift * 0.6));
        back.scale.setScalar(flying ? 1.4 : 1.15);
      }
    });
  });

  return (
    <group ref={group} visible={false}>
      {paths.map((path, i) => (
        <group key={i}>
          <Line
            points={path.points}
            color={ROUTE_COLOR}
            lineWidth={2}
            dashed
            dashSize={0.8}
            gapSize={0.5}
            transparent
            opacity={0.75}
          />
          <mesh
            ref={(m) => {
              cartons.current[2 * i] = m;
            }}
            visible={false}
          >
            <boxGeometry args={[0.95, 0.5, 1.08]} />
            <meshBasicMaterial color={ROUTE_COLOR} />
          </mesh>
          <mesh
            ref={(m) => {
              cartons.current[2 * i + 1] = m;
            }}
            visible={false}
          >
            <boxGeometry args={[0.95, 0.5, 1.08]} />
            <meshBasicMaterial color={PARTNER_COLOR} />
          </mesh>
        </group>
      ))}
    </group>
  );
}
