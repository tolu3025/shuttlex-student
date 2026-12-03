import { Camera, MapPin, Video, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { CampusLandmark } from "@/lib/student/model";

export function SpotReferenceModal({
  spot,
  onClose,
  onSetPickup,
  onSetDestination,
}: {
  spot: CampusLandmark;
  onClose: () => void;
  onSetPickup?: (() => void) | undefined;
  onSetDestination?: (() => void) | undefined;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Visual reference for ${spot.name}`}
    >
      <div className="max-h-[88vh] w-full max-w-md overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-2xl">
        <div className="mb-3 flex items-start justify-between gap-2">
          <div>
            <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-bold uppercase text-primary">
              <MapPin size={10} /> {spot.category || "Campus Spot"}
            </span>
            <h2 className="mt-1 text-base font-bold text-slate-900">{spot.name}</h2>
            {spot.subtitle && <p className="text-xs text-slate-500">{spot.subtitle}</p>}
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close reference">
            <X size={18} />
          </Button>
        </div>

        <div className="space-y-3">
          {/* Photo Reference */}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
            <div className="flex items-center gap-1.5 border-b border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700">
              <Camera size={13} className="text-primary" /> Spot Photo Reference
            </div>
            {spot.imageUrl ? (
              <img
                src={spot.imageUrl}
                alt={`${spot.name} pickup reference`}
                className="h-44 w-full object-cover"
              />
            ) : (
              <div className="px-3 py-5 text-center text-xs text-slate-500">
                No photo attached yet. Add <code className="font-mono text-[11px]">imageUrl</code>{" "}
                in QGIS (e.g. <code className="font-mono text-[11px]">/campus-media/{spot.id}.jpg</code>).
              </div>
            )}
          </div>

          {/* Video Reference */}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
            <div className="flex items-center gap-1.5 border-b border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700">
              <Video size={13} className="text-primary" /> Spot Video Walkthrough
            </div>
            {spot.videoUrl ? (
              <video
                src={spot.videoUrl}
                controls
                playsInline
                preload="metadata"
                className="h-48 w-full bg-black object-cover"
              />
            ) : (
              <div className="px-3 py-5 text-center text-xs text-slate-500">
                No video attached yet. Add <code className="font-mono text-[11px]">videoUrl</code>{" "}
                in QGIS (e.g. <code className="font-mono text-[11px]">/campus-media/{spot.id}.mp4</code>).
              </div>
            )}
          </div>
        </div>

        {(onSetPickup || onSetDestination) && (
          <div className="mt-4 flex gap-2">
            {onSetPickup && (
              <Button
                variant="outline"
                size="sm"
                className="flex-1"
                onClick={() => {
                  onSetPickup();
                  onClose();
                }}
              >
                Set as Pickup
              </Button>
            )}
            {onSetDestination && (
              <Button
                size="sm"
                className="flex-1 bg-slate-900 text-white hover:bg-slate-800"
                onClick={() => {
                  onSetDestination();
                  onClose();
                }}
              >
                Set as Dropoff
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
