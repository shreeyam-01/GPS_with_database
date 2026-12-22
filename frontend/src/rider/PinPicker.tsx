import type { Point, Stop } from "@aayo/transit";
import { METRES_X, METRES_Y } from "@aayo/transit/geometry";
import { MapPin, Minus, Plus, X } from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { paintLabels, setup } from "../map/geography";
import { useGestures } from "../map/gestures";
import { useStreets } from "../map/useStreets";
import { constrain, screen, world } from "../map/viewport";
import { normalizeQuery } from "../search";
import { useLanguage } from "./language";
import { nearbyStops } from "./Nearby";
import { useNetwork } from "./network";
import { Modal } from "./Search";
import { type Walk, walk } from "./walk";

type Props = { initial: Point; end: boolean; close: () => void; pick: (value: Walk) => void };

export function PinPicker({ initial, end, close, pick }: Props) {
  const { network } = useNetwork();
  const { name, t, distance } = useLanguage();
  const [query, setQuery] = useState("");
  const needle = normalizeQuery(query);
  const matches = needle
    ? network.stops
        .filter((stop) =>
          [stop.name, stop.nameNe, ...(stop.aliases ?? [])].some((term) =>
            normalizeQuery(term).includes(needle),
          ),
        )
        .slice(0, 5)
    : [];
  const box = useRef<HTMLDivElement>(null);
  const labels = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [camera, change] = useState({ ...world(initial), scale: 0.26 });
  const view = useMemo(() => constrain(camera, size), [camera, size]);
  const { dragging, ...gestures } = useGestures(size, change);
  const streets = useStreets(view, size);
  const point: Point = [85.325 + view.x / METRES_X, 27.7 - view.y / METRES_Y];
  const nearest = nearbyStops(network.stops, point).slice(0, 5);
  const title = end
    ? t("Pin your destination", "गन्तव्य छान्नुहोस्")
    : t("Pin your starting point", "सुरु गर्ने ठाउँ छान्नुहोस्");
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) =>
      setSize({ width: entry.contentRect.width, height: entry.contentRect.height }),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    if (!labels.current || !size.width) return;
    const ctx = setup(labels.current, size, view);
    if (ctx) paintLabels(ctx, size, view, streets.labels, []);
  }, [size, view, streets.labels]);
  function move(x: number, y: number) {
    change({ ...view, x: view.x + x / view.scale, y: view.y + y / view.scale });
  }
  function marker(stop: Stop) {
    const { x, y } = screen(stop.point, view, size);
    if (x < 0 || y < 0 || x > size.width || y > size.height) return null;
    return <span key={stop.id} className="pin-stop" style={{ left: x, top: y }} />;
  }
  return (
    <Modal label={title} close={close}>
      <div className="modal-head">
        <MapPin />
        <h2 className="flex-1 font-semibold">{title}</h2>
        <button
          className="icon-button"
          type="button"
          aria-label={t("Close", "बन्द गर्नुहोस्")}
          onClick={close}
        >
          <X />
        </button>
      </div>
      <div className="modal-scroll">
        <input
          type="search"
          className="pin-search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label={t("Search near a stop", "बिसौनी नजिक खोज्नुहोस्")}
          placeholder={t("Search near a stop…", "बिसौनी नजिक खोज्नुहोस्…")}
        />
        {matches.map((stop) => (
          <button
            key={stop.id}
            className="pin-choice"
            type="button"
            onClick={() => {
              change({ ...world(stop.point), scale: 0.4 });
              setQuery("");
              box.current?.querySelector<HTMLElement>(".pin-target")?.focus();
            }}
          >
            {name(stop)}
          </button>
        ))}
        {needle && !matches.length && (
          <p className="pin-help">{t("No matching stops", "बिसौनी भेटिएन")}</p>
        )}
        <div className="pin-picker" ref={box}>
          <div {...gestures} className={`map-surface ${dragging ? "moving" : ""}`}>
            <canvas ref={streets.ref} style={{ transform: streets.transform }} />
            <canvas ref={labels} />
            {network.stops.map(marker)}
            <button
              type="button"
              className="pin-target"
              aria-label={t("Tap or use arrows to move pin", "थिचेर वा तीरले ठाउँ सार्नुहोस्")}
              onKeyDown={(e) => {
                const offset: Record<string, [number, number]> = {
                  ArrowLeft: [-28, 0],
                  ArrowRight: [28, 0],
                  ArrowUp: [0, -28],
                  ArrowDown: [0, 28],
                };
                if (offset[e.key]) {
                  e.preventDefault();
                  move(...offset[e.key]);
                }
              }}
              onClick={(e) => {
                if (!e.detail) return;
                const rect = e.currentTarget.getBoundingClientRect();
                move(
                  e.clientX - rect.left - rect.width / 2,
                  e.clientY - rect.top - rect.height / 2,
                );
              }}
            >
              <MapPin />
            </button>
          </div>
          <div className="map-tool">
            {[1.6, 1 / 1.6].map((factor) => (
              <button
                key={factor}
                type="button"
                className="icon-button"
                aria-label={
                  factor > 1 ? t("Zoom in", "ठूलो बनाउनुहोस्") : t("Zoom out", "सानो बनाउनुहोस्")
                }
                onClick={() => change(constrain({ ...view, scale: view.scale * factor }, size))}
              >
                {factor > 1 ? <Plus /> : <Minus />}
              </button>
            ))}
          </div>
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
            © OpenStreetMap contributors
          </a>
        </div>
        <p className="pin-help">
          {streets.isError
            ? t(
                "Streets unavailable. Choose a stop by name.",
                "सडक उपलब्ध छैन। नामबाट बिसौनी छान्नुहोस्।",
              )
            : t(
                "Tap or drag the map. Choose a stop below. Walking estimates use straight-line distance.",
                "नक्सामा थिच्नुहोस् वा तान्नुहोस्। तल बिसौनी छान्नुहोस्। पैदल समय सिधा दूरीमा आधारित छ।",
              )}
        </p>
        {!nearest.length && (
          <p className="pin-help">
            {t("No stops within 5 km. Move the pin.", "५ किमिभित्र बिसौनी छैन। चिन्ह सार्नुहोस्।")}
          </p>
        )}
        {nearest.map(({ stop }) => {
          const value = walk(point, stop);
          return (
            <button type="button" className="pin-choice" key={stop.id} onClick={() => pick(value)}>
              <strong>{name(stop)}</strong>
              <span>
                {distance(value.metres)} ·{" "}
                {t(`~${value.minutes} min walk`, `~${value.minutes} मिनेट पैदल`)}
              </span>
            </button>
          );
        })}
      </div>
    </Modal>
  );
}
