package com.camtube.webapp;

import android.content.Context;
import android.content.Intent;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Custom Capacitor plugin bridging the CamTubeApp web player and the native
 * Android MediaPlaybackService (MediaSessionCompat + MediaStyle controls & widgets).
 */
@CapacitorPlugin(name = "CamTubeMediaSession")
public class CamTubeMediaSessionPlugin extends Plugin {

    @Override
    public void load() {
        super.load();
        MediaPlaybackService.setActionListener((action, seekTimeSeconds, seekOffsetSeconds) -> {
            JSObject payload = new JSObject();
            payload.put("action", action);
            if (seekTimeSeconds != null) {
                payload.put("seekTime", seekTimeSeconds);
            }
            if (seekOffsetSeconds != null) {
                payload.put("seekOffset", seekOffsetSeconds);
            }
            notifyListeners("mediaAction", payload);
        });
    }

    @Override
    protected void handleOnDestroy() {
        MediaPlaybackService.setActionListener(null);
        super.handleOnDestroy();
    }

    @PluginMethod
    public void setBackgroundPlaybackEnabled(PluginCall call) {
        boolean enabled = call.getBoolean("enabled", true);
        MediaPlaybackService.setBackgroundPlaybackEnabled(enabled);
        call.resolve();
    }

    @PluginMethod
    public void updateMetadata(PluginCall call) {
        Context ctx = getContext();
        if (ctx == null) {
            call.resolve();
            return;
        }

        String title = call.getString("title", "CamTubeApp");
        String artist = call.getString("artist", "");
        String album = call.getString("album", "CamTubeApp");
        String artworkUrl = call.getString("artworkUrl", "");
        double durationSec = call.getDouble("duration", 0.0);
        long durationMs = durationSec > 0 && Double.isFinite(durationSec)
            ? Math.round(durationSec * 1000.0)
            : 0L;

        Intent intent = new Intent(ctx, MediaPlaybackService.class);
        intent.setAction(MediaPlaybackService.ACTION_UPDATE_METADATA);
        intent.putExtra(MediaPlaybackService.EXTRA_TITLE, title);
        intent.putExtra(MediaPlaybackService.EXTRA_ARTIST, artist);
        intent.putExtra(MediaPlaybackService.EXTRA_ALBUM, album);
        intent.putExtra(MediaPlaybackService.EXTRA_ARTWORK_URL, artworkUrl);
        intent.putExtra(MediaPlaybackService.EXTRA_DURATION_MS, durationMs);

        startServiceSafely(ctx, intent);
        call.resolve();
    }

    @PluginMethod
    public void updatePlaybackState(PluginCall call) {
        Context ctx = getContext();
        if (ctx == null) {
            call.resolve();
            return;
        }

        boolean isPlaying = call.getBoolean("isPlaying", false);
        boolean isBuffering = call.getBoolean("isBuffering", false);
        double positionSec = call.getDouble("position", 0.0);
        double durationSec = call.getDouble("duration", 0.0);
        double rate = call.getDouble("playbackRate", 1.0);
        boolean canPlayPrevious = call.getBoolean("canPlayPrevious", false);

        long positionMs = positionSec > 0 && Double.isFinite(positionSec)
            ? Math.round(positionSec * 1000.0)
            : 0L;
        long durationMs = durationSec > 0 && Double.isFinite(durationSec)
            ? Math.round(durationSec * 1000.0)
            : 0L;
        float safeRate = (rate > 0 && Double.isFinite(rate)) ? (float) rate : 1.0f;

        Intent intent = new Intent(ctx, MediaPlaybackService.class);
        intent.setAction(MediaPlaybackService.ACTION_UPDATE_STATE);
        intent.putExtra(MediaPlaybackService.EXTRA_IS_PLAYING, isPlaying);
        intent.putExtra(MediaPlaybackService.EXTRA_IS_BUFFERING, isBuffering);
        intent.putExtra(MediaPlaybackService.EXTRA_POSITION_MS, positionMs);
        intent.putExtra(MediaPlaybackService.EXTRA_DURATION_MS, durationMs);
        intent.putExtra(MediaPlaybackService.EXTRA_PLAYBACK_RATE, safeRate);
        intent.putExtra(MediaPlaybackService.EXTRA_CAN_PLAY_PREVIOUS, canPlayPrevious);

        startServiceSafely(ctx, intent);
        call.resolve();
    }

    @PluginMethod
    public void stopSession(PluginCall call) {
        Context ctx = getContext();
        if (ctx != null) {
            try {
                Intent intent = new Intent(ctx, MediaPlaybackService.class);
                intent.setAction(MediaPlaybackService.ACTION_STOP_SESSION);
                ctx.startService(intent);
            } catch (Exception ignored) {
                // Service may already be stopped
            }
        }
        call.resolve();
    }

    private static void startServiceSafely(Context ctx, Intent intent) {
        try {
            ContextCompat.startForegroundService(ctx, intent);
        } catch (Exception ignored) {
            try {
                ctx.startService(intent);
            } catch (Exception ignoredAgain) {
                // Safely ignore background service start restriction if app is already backgrounded
            }
        }
    }
}
