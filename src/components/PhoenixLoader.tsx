import React from 'react';
import { motion, MotionConfig } from 'motion/react';

interface PhoenixLoaderProps {
  message?: string;
  subtitle?: string;
  fullScreen?: boolean;
}

export function PhoenixLoader({
  message = 'Loading Nexgrid Admin System...',
  subtitle = 'Nexgrid Digital Solutions',
  fullScreen = true,
}: PhoenixLoaderProps) {
  return (
    <MotionConfig reducedMotion="user">
      <div
        role="status"
        aria-live="polite"
        className={
          fullScreen
            ? 'min-h-screen bg-slate-50 flex flex-col items-center justify-center px-4 text-center'
            : 'flex flex-col items-center justify-center py-8 px-4 text-center'
        }
      >
        <div
          className={`relative flex items-center justify-center ${
            fullScreen ? 'h-24 w-24' : 'h-16 w-16'
          }`}
        >
          {/* Expanding sky-blue pulse halo */}
          <motion.span
            aria-hidden="true"
            animate={{ scale: [0.92, 1.35], opacity: [0.55, 0] }}
            transition={{
              duration: 1.8,
              repeat: Infinity,
              ease: 'easeOut',
            }}
            className="absolute inset-0 rounded-full border border-sky-400/60 bg-sky-100/40"
          />

          {/* Orbital spinner ring */}
          <span
            aria-hidden="true"
            className="absolute inset-0 rounded-full border-2 border-sky-100 border-t-sky-500 animate-spin"
          />

          {/* Phoenix logo emblem */}
          <div
            className={`relative overflow-hidden rounded-full border border-slate-200/90 bg-white shadow-sm flex items-center justify-center ${
              fullScreen ? 'h-16 w-16' : 'h-11 w-11'
            }`}
          >
            <motion.img
              src="./src/assets/images/nexgrid_phoenix_logo_1796807467274.jpg"
              alt="Nexgrid Digital Solutions logo"
              referrerPolicy="no-referrer"
              animate={{ y: [0, -2, 0], scale: [1, 1.05, 1] }}
              transition={{
                duration: 2.2,
                repeat: Infinity,
                ease: 'easeInOut',
              }}
              className="h-full w-full object-contain object-center p-1.5"
            />
          </div>
        </div>

        <div className={fullScreen ? 'mt-4 space-y-1' : 'mt-3 space-y-0.5'}>
          {subtitle && (
            <p className="text-xs font-semibold tracking-wide text-sky-600">
              {subtitle}
            </p>
          )}
          <p className="text-sm font-medium text-slate-600">{message}</p>
        </div>
      </div>
    </MotionConfig>
  );
}
