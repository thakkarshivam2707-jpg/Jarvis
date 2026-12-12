import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { MemoryCategorySchema, redactSecrets } from './packages/shared-contracts/src/index.ts';
import { JarvisHostEngine } from './server/hostEngine.ts';

const PORT = Number(process.env.PORT || 3000);
const hostEngine = new JarvisHostEngine();
const sessionToken = crypto.randomBytes(32).toString('hex');

function requireLocalAuth(req: Request, res: Response, next: NextFunction): void {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) {
    res.status(401).json({ code: 'ERR_AUTH_INVALID', message: 'Missing local host session token.' });
    return;
  }
  const token = auth.slice('Bearer '.length).trim();
  const a = Buffer.from(token, 'utf8');
  const b = Buffer.from(sessionToken, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    res.status(401).json({ code: 'ERR_AUTH_INVALID', message: 'Invalid local host session token.' });
    return;
  }
  next();
}

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '6mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, phase: 12 });
  });

  app.get('/healthz', (_req, res) => {
    res.json({ ok: true, phase: 12 });
  });

  // Same-origin local session handshake (held strictly in JS memory on the client)
  app.post('/api/auth/handshake', (req, res) => {
    const origin = req.headers.origin;
    const rawHost = req.headers.host;
    const forwardedHostHeader = req.headers['x-forwarded-host'];
    const forwardedHost =
      typeof forwardedHostHeader === 'string'
        ? forwardedHostHeader.split(',')[0]?.trim()
        : Array.isArray(forwardedHostHeader)
          ? forwardedHostHeader[0]?.trim()
          : undefined;
    const secFetchSite =
      typeof req.headers['sec-fetch-site'] === 'string' ? req.headers['sec-fetch-site'] : undefined;

    if (origin) {
      let originHost = origin;
      let originHostname = origin;
      try {
        const parsed = new URL(origin);
        originHost = parsed.host;
        originHostname = parsed.hostname;
      } catch {
        // Keep raw string fallback
      }

      const candidateHosts = [forwardedHost, rawHost, req.hostname].filter(
        (h): h is string => Boolean(h)
      );
      const hostMatches = candidateHosts.some(
        (h) => h === originHost || h.split(':')[0] === originHostname
      );
      const isLoopbackPair =
        ['localhost', '127.0.0.1', '0.0.0.0'].includes(originHostname) &&
        candidateHosts.some((h) => ['localhost', '127.0.0.1', '0.0.0.0'].includes(h.split(':')[0] ?? ''));
      const isSameOriginFetch = secFetchSite === 'same-origin';

      if (secFetchSite === 'cross-site' || (!hostMatches && !isLoopbackPair && !isSameOriginFetch)) {
        res.status(403).json({ code: 'ERR_AUTH_INVALID', message: 'Origin mismatch.' });
        return;
      }
    }

    res.json({
      token: sessionToken,
      status: hostEngine.getStatus(),
    });
  });

  app.get('/api/system/status', requireLocalAuth, async (_req, res) => {
    await hostEngine.refreshSidecarHealth();
    res.json(hostEngine.getStatus());
  });

  app.post('/api/system/emergency-stop', requireLocalAuth, async (req, res) => {
    const bodySchema = z.object({
      source: z.enum(['ui', 'hotkey', 'tray', 'remote']).default('ui'),
      reason: z.string().trim().min(1).max(160).default('User triggered emergency stop'),
    });
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'ERR_VALIDATION_FAILED', message: 'Invalid emergency stop payload.' });
      return;
    }
    const status = await hostEngine.triggerEmergencyStop(parsed.data.source, parsed.data.reason);
    res.json(status);
  });

  app.post('/api/system/reset-emergency-stop', requireLocalAuth, async (_req, res) => {
    const status = await hostEngine.resetEmergencyStop();
    res.json(status);
  });

  app.post('/api/system/rotate-ipc-key', requireLocalAuth, async (_req, res) => {
    try {
      const rotated = await hostEngine.rotateIpcKey();
      res.json(rotated);
    } catch (err) {
      res.status(500).json({
        code: 'ERR_SIDECAR_UNAVAILABLE',
        message: err instanceof Error ? err.message : 'Unable to rotate IPC HMAC key.',
      });
    }
  });

  app.get('/api/settings', requireLocalAuth, (_req, res) => {
    res.json(hostEngine.getSettings());
  });

  app.put('/api/settings', requireLocalAuth, (req, res) => {
    try {
      const updated = hostEngine.updateSettings(req.body);
      res.json(updated);
    } catch {
      res.status(400).json({ code: 'ERR_VALIDATION_FAILED', message: 'Invalid settings payload.' });
    }
  });

  app.get('/api/permissions', requireLocalAuth, (_req, res) => {
    res.json(hostEngine.listPolicies());
  });

  app.post('/api/permissions', requireLocalAuth, (req, res) => {
    try {
      const created = hostEngine.addPolicy(req.body);
      res.status(201).json(created);
    } catch {
      res.status(400).json({ code: 'ERR_VALIDATION_FAILED', message: 'Invalid permission policy.' });
    }
  });

  app.delete('/api/permissions/:id', requireLocalAuth, (req, res) => {
    const id = String(req.params.id ?? '');
    if (!id || !/^[a-zA-Z0-9_-]+$/.test(id)) {
      res.status(400).json({ code: 'ERR_VALIDATION_FAILED', message: 'Invalid policy ID.' });
      return;
    }
    const deleted = hostEngine.deletePolicy(id);
    if (!deleted) {
      res.status(404).json({ code: 'ERR_VALIDATION_FAILED', message: 'Policy not found.' });
      return;
    }
    res.json({ deleted: true });
  });

  app.get('/api/audit', requireLocalAuth, (req, res) => {
    const moduleFilter = typeof req.query.module === 'string' ? req.query.module : undefined;
    const outcomeFilter = typeof req.query.outcome === 'string' ? req.query.outcome : undefined;
    res.json(hostEngine.queryAudit({ module: moduleFilter, outcome: outcomeFilter }));
  });

  app.post('/api/audit/verify', requireLocalAuth, (_req, res) => {
    res.json(hostEngine.verifyAuditChain());
  });

  app.post('/api/security/dlp-scan', requireLocalAuth, (req, res) => {
    const parsed = z.object({ sample: z.string().max(4000) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'ERR_VALIDATION_FAILED', message: 'Sample text required.' });
      return;
    }
    res.json(redactSecrets(parsed.data.sample));
  });

  app.get('/api/vision/calibration', requireLocalAuth, (_req, res) => {
    res.json(hostEngine.getVisionCalibration());
  });

  app.put('/api/vision/calibration', requireLocalAuth, async (req, res) => {
    try {
      const updated = await hostEngine.updateVisionCalibration(req.body);
      res.json(updated);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invalid calibration payload.';
      const isHmacError = msg.startsWith('ERR_AUTH_INVALID');
      const statusSnap = hostEngine.getStatus();
      res.status(isHmacError ? 403 : 400).json({
        code: isHmacError ? 'ERR_AUTH_INVALID' : 'ERR_VALIDATION_FAILED',
        message: msg,
        hmacStage: isHmacError ? statusSnap.sidecar.hmacFailureStage : null,
        hmacMismatchDetail: isHmacError ? statusSnap.sidecar.hmacMismatchDetail : null,
      });
    }
  });

  app.post('/api/vision/camera/start', requireLocalAuth, async (req, res) => {
    try {
      const status = await hostEngine.startCamera(req.body);
      res.json(status);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to start camera.';
      const code = message.startsWith('ERR_EMERGENCY_STOP_ACTIVE')
        ? 'ERR_EMERGENCY_STOP_ACTIVE'
        : 'ERR_PERMISSION_DENIED';
      res.status(403).json({ code, message });
    }
  });

  app.post('/api/vision/camera/stop', requireLocalAuth, async (_req, res) => {
    const status = await hostEngine.stopCamera();
    res.json(status);
  });

  app.get('/api/gestures/config', requireLocalAuth, (_req, res) => {
    res.json(hostEngine.getGestureConfig());
  });

  app.put('/api/gestures/config', requireLocalAuth, async (req, res) => {
    try {
      const updated = await hostEngine.updateGestureConfig(req.body);
      res.json(updated);
    } catch (err) {
      res.status(400).json({
        code: 'ERR_VALIDATION_FAILED',
        message: err instanceof Error ? err.message : 'Invalid gesture config.',
      });
    }
  });

  app.get('/api/gestures/profiles', requireLocalAuth, (_req, res) => {
    res.json(hostEngine.listGestureProfiles());
  });

  app.post('/api/gestures/profiles', requireLocalAuth, (req, res) => {
    try {
      const created = hostEngine.addGestureProfile(req.body);
      res.status(201).json(created);
    } catch (err) {
      res.status(400).json({
        code: 'ERR_VALIDATION_FAILED',
        message: err instanceof Error ? err.message : 'Invalid gesture profile.',
      });
    }
  });

  app.put('/api/gestures/profiles/:id', requireLocalAuth, (req, res) => {
    const id = String(req.params.id ?? '');
    if (!/^[a-zA-Z0-9_-]+$/.test(id)) {
      res.status(400).json({ code: 'ERR_VALIDATION_FAILED', message: 'Invalid gesture profile ID.' });
      return;
    }
    try {
      const updated = hostEngine.updateGestureProfile(id, req.body);
      if (!updated) {
        res.status(404).json({ code: 'ERR_VALIDATION_FAILED', message: 'Gesture profile not found.' });
        return;
      }
      res.json(updated);
    } catch (err) {
      res.status(400).json({
        code: 'ERR_VALIDATION_FAILED',
        message: err instanceof Error ? err.message : 'Invalid gesture profile payload.',
      });
    }
  });

  app.delete('/api/gestures/profiles/:id', requireLocalAuth, (req, res) => {
    const id = String(req.params.id ?? '');
    if (!/^[a-zA-Z0-9_-]+$/.test(id)) {
      res.status(400).json({ code: 'ERR_VALIDATION_FAILED', message: 'Invalid gesture profile ID.' });
      return;
    }
    const deleted = hostEngine.deleteGestureProfile(id);
    if (!deleted) {
      res.status(404).json({ code: 'ERR_VALIDATION_FAILED', message: 'Gesture profile not found.' });
      return;
    }
    res.json({ deleted: true });
  });

  app.post('/api/gestures/evaluate', requireLocalAuth, async (req, res) => {
    const schema = z.object({
      hands: z.array(z.array(z.object({ x: z.number(), y: z.number(), z: z.number().default(0) })).length(21)).max(2),
      timestampMs: z.number().nonnegative(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'ERR_VALIDATION_FAILED', message: 'Invalid landmark frame.' });
      return;
    }
    try {
      const result = await hostEngine.evaluateGestureFrame(parsed.data.hands, parsed.data.timestampMs);
      res.json(result);
    } catch (err) {
      res.status(503).json({
        code: 'ERR_SIDECAR_UNAVAILABLE',
        message: err instanceof Error ? err.message : 'Sidecar unavailable.',
      });
    }
  });

  app.get('/api/desktop/state', requireLocalAuth, async (_req, res) => {
    try {
      const snapshot = await hostEngine.getDesktopState();
      res.json(snapshot);
    } catch (err) {
      res.status(503).json({
        code: 'ERR_SIDECAR_UNAVAILABLE',
        message: err instanceof Error ? err.message : 'Desktop driver unavailable.',
      });
    }
  });

  app.post('/api/desktop/execute', requireLocalAuth, async (req, res) => {
    try {
      const result = await hostEngine.executeDesktopAction(req.body);
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Desktop action failed.';
      if (message.startsWith('ERR_EMERGENCY_STOP_ACTIVE')) {
        res.status(403).json({ code: 'ERR_EMERGENCY_STOP_ACTIVE', message });
        return;
      }
      if (message.startsWith('ERR_SECRET_DETECTED')) {
        res.status(403).json({ code: 'ERR_SECRET_DETECTED', message });
        return;
      }
      if (message.startsWith('ERR_PERMISSION_DENIED')) {
        res.status(403).json({ code: 'ERR_PERMISSION_DENIED', message });
        return;
      }
      res.status(400).json({ code: 'ERR_VALIDATION_FAILED', message });
    }
  });

  app.get('/api/desktop/apps', requireLocalAuth, (_req, res) => {
    res.json(hostEngine.listAllowedApps());
  });

  app.post('/api/desktop/apps', requireLocalAuth, (req, res) => {
    try {
      const appItem = hostEngine.addAllowedApp(req.body);
      res.status(201).json(appItem);
    } catch (err) {
      res.status(400).json({
        code: 'ERR_VALIDATION_FAILED',
        message: err instanceof Error ? err.message : 'Invalid allowed app.',
      });
    }
  });

  app.delete('/api/desktop/apps/:id', requireLocalAuth, (req, res) => {
    const id = String(req.params.id ?? '');
    if (!/^[a-zA-Z0-9_-]+$/.test(id)) {
      res.status(400).json({ code: 'ERR_VALIDATION_FAILED', message: 'Invalid app ID.' });
      return;
    }
    const deleted = hostEngine.deleteAllowedApp(id);
    if (!deleted) {
      res.status(404).json({ code: 'ERR_VALIDATION_FAILED', message: 'Allowed app not found.' });
      return;
    }
    res.json({ deleted: true });
  });

  app.get('/api/approvals', requireLocalAuth, (_req, res) => {
    res.json(hostEngine.listApprovals());
  });

  app.post('/api/approvals/:id/decide', requireLocalAuth, async (req, res) => {
    const id = String(req.params.id ?? '');
    if (!/^[a-zA-Z0-9_-]+$/.test(id)) {
      res.status(400).json({ code: 'ERR_VALIDATION_FAILED', message: 'Invalid approval ID.' });
      return;
    }
    const parsed = z.object({ decision: z.enum(['APPROVE', 'DENY']) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'ERR_VALIDATION_FAILED', message: 'Decision must be APPROVE or DENY.' });
      return;
    }
    try {
      const result = await hostEngine.decideApproval(id, parsed.data.decision);
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to process approval decision.';
      if (message.startsWith('ERR_APPROVAL_EXPIRED')) {
        res.status(410).json({ code: 'ERR_APPROVAL_EXPIRED', message });
        return;
      }
      if (message.startsWith('ERR_EMERGENCY_STOP_ACTIVE')) {
        res.status(403).json({ code: 'ERR_EMERGENCY_STOP_ACTIVE', message });
        return;
      }
      res.status(400).json({ code: 'ERR_VALIDATION_FAILED', message });
    }
  });

  app.get('/api/voice/config', requireLocalAuth, (_req, res) => {
    res.json(hostEngine.getVoiceConfig());
  });

  app.put('/api/voice/config', requireLocalAuth, (req, res) => {
    try {
      const updated = hostEngine.updateVoiceConfig(req.body);
      res.json(updated);
    } catch (err) {
      res.status(400).json({
        code: 'ERR_VALIDATION_FAILED',
        message: err instanceof Error ? err.message : 'Invalid voice configuration.',
      });
    }
  });

  app.post('/api/voice/mic/start', requireLocalAuth, async (req, res) => {
    try {
      const status = await hostEngine.startMic(req.body);
      res.json(status);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to start microphone.';
      const code = message.startsWith('ERR_EMERGENCY_STOP_ACTIVE')
        ? 'ERR_EMERGENCY_STOP_ACTIVE'
        : 'ERR_PERMISSION_DENIED';
      res.status(403).json({ code, message });
    }
  });

  app.post('/api/voice/mic/stop', requireLocalAuth, async (_req, res) => {
    const status = await hostEngine.stopMic();
    res.json(status);
  });

  app.post('/api/voice/capabilities', requireLocalAuth, async (req, res) => {
    const schema = z.object({
      browserSttAvailable: z.boolean().default(false),
      browserVoices: z
        .array(
          z.object({
            name: z.string().max(160),
            lang: z.string().max(40),
            localService: z.boolean().default(false),
          })
        )
        .default([]),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ code: 'ERR_VALIDATION_FAILED', message: 'Invalid voice probe payload.' });
      return;
    }
    try {
      const matrix = await hostEngine.getVoiceCapabilities(parsed.data);
      res.json(matrix);
    } catch (err) {
      res.status(503).json({
        code: 'ERR_SIDECAR_UNAVAILABLE',
        message: err instanceof Error ? err.message : 'Voice sidecar unavailable.',
      });
    }
  });

  app.post('/api/voice/detect', requireLocalAuth, async (req, res) => {
    const parsed = z.object({ text: z.string().trim().min(1).max(2000) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'ERR_VALIDATION_FAILED', message: 'Transcript text required.' });
      return;
    }
    try {
      const result = await hostEngine.detectVoiceCommand(parsed.data.text);
      res.json(result);
    } catch (err) {
      res.status(503).json({
        code: 'ERR_SIDECAR_UNAVAILABLE',
        message: err instanceof Error ? err.message : 'Voice detector unavailable.',
      });
    }
  });

  app.post('/api/voice/transcribe', requireLocalAuth, async (req, res) => {
    const parsed = z
      .object({
        audioBase64: z.string().min(24).max(5_500_000),
        mimeType: z.enum(['audio/wav', 'audio/webm', 'audio/ogg', 'audio/mp3']).default('audio/wav'),
        languageHint: z.string().max(32).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'ERR_VALIDATION_FAILED', message: 'Valid audio payload required.' });
      return;
    }
    try {
      const result = await hostEngine.transcribeVoiceAudio(parsed.data);
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Voice audio transcription failed.';
      const status = message.startsWith('ERR_EMERGENCY_STOP_ACTIVE')
        ? 403
        : message.startsWith('ERR_CLOUD_')
          ? 502
          : 500;
      res.status(status).json({
        code: message.split(':')[0] || 'ERR_VOICE_TRANSCRIBE_FAILED',
        message,
      });
    }
  });

  app.post('/api/voice/respond', requireLocalAuth, async (req, res) => {
    const parsed = z
      .object({
        text: z.string().trim().min(1).max(2000),
        mode: z.enum(['WAKE_WORD', 'PUSH_TO_TALK']).optional(),
        speakAudio: z.boolean().optional(),
        audioOrigin: z.enum(['microphone', 'web_media', 'tts_loopback', 'system_audio', 'companion']).optional(),
        backgroundContext: z.boolean().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'ERR_VALIDATION_FAILED', message: 'Transcript text required.' });
      return;
    }
    try {
      const result = await hostEngine.processVoiceCommand(parsed.data);
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Voice response failed.';
      const status =
        message.startsWith('ERR_EMERGENCY_STOP_ACTIVE') ||
        message.startsWith('ERR_UNTRUSTED_AUDIO_ORIGIN') ||
        message.startsWith('ERR_VOICE_DISABLED') ||
        message.startsWith('ERR_BACKGROUND_DISABLED') ||
        message.startsWith('ERR_PTT_DISABLED')
          ? 403
          : 500;
      res.status(status).json({
        code: message.split(':')[0] || 'ERR_VOICE_RESPONSE_FAILED',
        message,
      });
    }
  });

  app.post('/api/voice/confirm-fallback', requireLocalAuth, async (req, res) => {
    const parsed = z
      .object({
        decision: z.enum(['CONFIRM', 'CANCEL']),
        speakAudio: z.boolean().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'ERR_VALIDATION_FAILED', message: 'Decision must be CONFIRM or CANCEL.' });
      return;
    }
    try {
      const result = await hostEngine.confirmPendingBrowserSearch(
        parsed.data.decision,
        Boolean(parsed.data.speakAudio)
      );
      res.json(result);
    } catch (err) {
      res.status(500).json({
        code: 'ERR_VOICE_CONFIRM_FAILED',
        message: err instanceof Error ? err.message : 'Failed to process confirmation.',
      });
    }
  });

  app.post('/api/desktop/check-app', requireLocalAuth, async (req, res) => {
    const parsed = z.object({ appName: z.string().trim().min(1).max(120) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'ERR_VALIDATION_FAILED', message: 'appName is required.' });
      return;
    }
    try {
      res.json(await hostEngine.checkDesktopAppInstalled(parsed.data.appName));
    } catch (err) {
      res.status(503).json({
        code: 'ERR_SIDECAR_UNAVAILABLE',
        message: err instanceof Error ? err.message : 'Sidecar unavailable.',
      });
    }
  });

  app.get('/api/ai/state', requireLocalAuth, (_req, res) => {
    res.json(hostEngine.getAiState());
  });

  app.get('/api/ai/tools', requireLocalAuth, async (_req, res) => {
    try {
      const registry = await hostEngine.listToolRegistry();
      res.json(registry);
    } catch (err) {
      res.status(503).json({
        code: 'ERR_SIDECAR_UNAVAILABLE',
        message: err instanceof Error ? err.message : 'Brain tool registry unavailable.',
      });
    }
  });

  app.post('/api/ai/plan', requireLocalAuth, async (req, res) => {
    try {
      const result = await hostEngine.submitAiPrompt(req.body);
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'AI planning failed.';
      if (message.startsWith('ERR_EMERGENCY_STOP_ACTIVE')) {
        res.status(403).json({ code: 'ERR_EMERGENCY_STOP_ACTIVE', message });
        return;
      }
      if (message.startsWith('ERR_PERMISSION_DENIED')) {
        res.status(403).json({ code: 'ERR_PERMISSION_DENIED', message });
        return;
      }
      if (message.startsWith('ERR_CLOUD_')) {
        res.status(502).json({ code: message.split(':')[0], message });
        return;
      }
      res.status(400).json({ code: 'ERR_VALIDATION_FAILED', message });
    }
  });

  app.post('/api/ai/plans/:id/execute', requireLocalAuth, async (req, res) => {
    const id = String(req.params.id ?? '');
    if (!/^[a-zA-Z0-9_-]+$/.test(id)) {
      res.status(400).json({ code: 'ERR_VALIDATION_FAILED', message: 'Invalid plan ID.' });
      return;
    }
    try {
      const result = await hostEngine.executeAiPlan(id);
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'AI plan execution failed.';
      if (message.startsWith('ERR_EMERGENCY_STOP_ACTIVE')) {
        res.status(403).json({ code: 'ERR_EMERGENCY_STOP_ACTIVE', message });
        return;
      }
      if (message.startsWith('ERR_VALIDATION_FAILED')) {
        res.status(404).json({ code: 'ERR_VALIDATION_FAILED', message });
        return;
      }
      res.status(400).json({ code: 'ERR_EXECUTION_FAILED', message });
    }
  });

  app.post('/api/ai/plans/:id/reject', requireLocalAuth, (req, res) => {
    const id = String(req.params.id ?? '');
    if (!/^[a-zA-Z0-9_-]+$/.test(id)) {
      res.status(400).json({ code: 'ERR_VALIDATION_FAILED', message: 'Invalid plan ID.' });
      return;
    }
    try {
      const plan = hostEngine.rejectAiPlan(id);
      res.json(plan);
    } catch (err) {
      res.status(404).json({
        code: 'ERR_VALIDATION_FAILED',
        message: err instanceof Error ? err.message : 'Plan not found.',
      });
    }
  });

  app.post('/api/ai/clear', requireLocalAuth, (_req, res) => {
    res.json(hostEngine.clearAiSession());
  });

  app.get('/api/terminal/capabilities', requireLocalAuth, async (_req, res) => {
    try {
      const runners = await hostEngine.getTerminalCapabilities();
      res.json({ runners });
    } catch (err) {
      res.status(503).json({
        code: 'ERR_SIDECAR_UNAVAILABLE',
        message: err instanceof Error ? err.message : 'Terminal runner unavailable.',
      });
    }
  });

  app.get('/api/terminal/jobs', requireLocalAuth, async (_req, res) => {
    const jobs = await hostEngine.listTerminalJobs();
    res.json(jobs);
  });

  app.post('/api/terminal/propose', requireLocalAuth, async (req, res) => {
    try {
      const result = await hostEngine.proposeTerminalCommand(req.body);
      res.status(201).json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to propose terminal command.';
      if (message.startsWith('ERR_EMERGENCY_STOP_ACTIVE')) {
        res.status(403).json({ code: 'ERR_EMERGENCY_STOP_ACTIVE', message });
        return;
      }
      if (message.startsWith('ERR_SECRET_DETECTED')) {
        res.status(403).json({ code: 'ERR_SECRET_DETECTED', message });
        return;
      }
      if (message.startsWith('ERR_PERMISSION_DENIED')) {
        res.status(403).json({ code: 'ERR_PERMISSION_DENIED', message });
        return;
      }
      res.status(400).json({ code: 'ERR_VALIDATION_FAILED', message });
    }
  });

  app.get('/api/terminal/jobs/:id/poll', requireLocalAuth, async (req, res) => {
    const id = String(req.params.id ?? '');
    if (!/^[a-zA-Z0-9_-]+$/.test(id)) {
      res.status(400).json({ code: 'ERR_VALIDATION_FAILED', message: 'Invalid terminal job ID.' });
      return;
    }
    try {
      const job = await hostEngine.pollTerminalJob(id);
      res.json(job);
    } catch (err) {
      res.status(404).json({
        code: 'ERR_VALIDATION_FAILED',
        message: err instanceof Error ? err.message : 'Terminal job not found.',
      });
    }
  });

  app.post('/api/terminal/jobs/:id/cancel', requireLocalAuth, async (req, res) => {
    const id = String(req.params.id ?? '');
    if (!/^[a-zA-Z0-9_-]+$/.test(id)) {
      res.status(400).json({ code: 'ERR_VALIDATION_FAILED', message: 'Invalid terminal job ID.' });
      return;
    }
    try {
      const job = await hostEngine.cancelTerminalJob(id);
      res.json(job);
    } catch (err) {
      res.status(404).json({
        code: 'ERR_VALIDATION_FAILED',
        message: err instanceof Error ? err.message : 'Terminal job not found.',
      });
    }
  });

  app.post('/api/screen/capabilities', requireLocalAuth, async (req, res) => {
    try {
      const browserSupported = Boolean((req.body as Record<string, unknown>)?.browserDisplayMediaSupported);
      const caps = await hostEngine.getScreenCapabilities(browserSupported);
      res.json(caps);
    } catch (err) {
      res.status(503).json({
        code: 'ERR_SIDECAR_UNAVAILABLE',
        message: err instanceof Error ? err.message : 'Screen capabilities probe failed.',
      });
    }
  });

  app.get('/api/screen/analyses', requireLocalAuth, (_req, res) => {
    res.json(hostEngine.listScreenAnalyses());
  });

  app.post('/api/screen/analyze', requireLocalAuth, async (req, res) => {
    try {
      const outcome = await hostEngine.analyzeScreen(req.body);
      res.json(outcome);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Screen analysis failed.';
      if (message.startsWith('ERR_EMERGENCY_STOP_ACTIVE')) {
        res.status(403).json({ code: 'ERR_EMERGENCY_STOP_ACTIVE', message });
        return;
      }
      if (message.startsWith('ERR_PERMISSION_DENIED')) {
        res.status(403).json({ code: 'ERR_PERMISSION_DENIED', message });
        return;
      }
      if (message.startsWith('ERR_CLOUD_UNAVAILABLE')) {
        res.status(503).json({ code: 'ERR_CLOUD_UNAVAILABLE', message });
        return;
      }
      res.status(400).json({ code: 'ERR_VALIDATION_FAILED', message });
    }
  });

  app.post('/api/screen/propose-cloud', requireLocalAuth, async (req, res) => {
    try {
      const outcome = await hostEngine.proposeCloudScreenAnalysis(req.body);
      res.status(201).json(outcome);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to queue cloud screen approval.';
      if (message.startsWith('ERR_EMERGENCY_STOP_ACTIVE')) {
        res.status(403).json({ code: 'ERR_EMERGENCY_STOP_ACTIVE', message });
        return;
      }
      if (message.startsWith('ERR_PERMISSION_DENIED')) {
        res.status(403).json({ code: 'ERR_PERMISSION_DENIED', message });
        return;
      }
      res.status(400).json({ code: 'ERR_VALIDATION_FAILED', message });
    }
  });

  // Phase 9: Memory Inspector & DLP Guard Routes
  app.get('/api/memory', requireLocalAuth, (req, res) => {
    const rawCat = typeof req.query.category === 'string' ? req.query.category : undefined;
    if (rawCat && rawCat !== 'all') {
      const parsed = MemoryCategorySchema.safeParse(rawCat);
      if (!parsed.success) {
        res.status(400).json({ code: 'ERR_VALIDATION_FAILED', message: 'Invalid memory category.' });
        return;
      }
      res.json(hostEngine.listMemoryItems(parsed.data));
      return;
    }
    res.json(hostEngine.listMemoryItems());
  });

  app.post('/api/memory', requireLocalAuth, async (req, res) => {
    try {
      const created = await hostEngine.upsertMemoryItem(req.body);
      res.status(201).json(created);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to save memory item.';
      if (message.startsWith('ERR_SECRET_DETECTED')) {
        res.status(403).json({ code: 'ERR_SECRET_DETECTED', message });
        return;
      }
      res.status(400).json({ code: 'ERR_VALIDATION_FAILED', message });
    }
  });

  app.put('/api/memory/:id', requireLocalAuth, async (req, res) => {
    const id = String(req.params.id ?? '');
    if (!/^[a-zA-Z0-9_-]+$/.test(id)) {
      res.status(400).json({ code: 'ERR_VALIDATION_FAILED', message: 'Invalid memory ID.' });
      return;
    }
    try {
      const updated = await hostEngine.upsertMemoryItem(req.body, id);
      res.json(updated);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to update memory item.';
      if (message.startsWith('ERR_SECRET_DETECTED')) {
        res.status(403).json({ code: 'ERR_SECRET_DETECTED', message });
        return;
      }
      res.status(400).json({ code: 'ERR_VALIDATION_FAILED', message });
    }
  });

  app.delete('/api/memory/:id', requireLocalAuth, (req, res) => {
    const id = String(req.params.id ?? '');
    if (!/^[a-zA-Z0-9_-]+$/.test(id)) {
      res.status(400).json({ code: 'ERR_VALIDATION_FAILED', message: 'Invalid memory ID.' });
      return;
    }
    const deleted = hostEngine.deleteMemoryItem(id);
    if (!deleted) {
      res.status(404).json({ code: 'ERR_VALIDATION_FAILED', message: 'Memory item not found.' });
      return;
    }
    res.json({ deleted: true });
  });

  app.post('/api/memory/purge', requireLocalAuth, (_req, res) => {
    res.json(hostEngine.purgeMemoryItems());
  });

  app.get('/api/memory/export', requireLocalAuth, (_req, res) => {
    res.json(hostEngine.exportMemoryJson());
  });

  // Phase 9: Automation Studio & Workflow Runner Routes
  app.get('/api/automation/workflows', requireLocalAuth, (_req, res) => {
    res.json(hostEngine.listWorkflows());
  });

  app.post('/api/automation/workflows', requireLocalAuth, (req, res) => {
    try {
      const wf = hostEngine.createWorkflow(req.body);
      res.status(201).json(wf);
    } catch (err) {
      res.status(400).json({
        code: 'ERR_VALIDATION_FAILED',
        message: err instanceof Error ? err.message : 'Invalid workflow definition.',
      });
    }
  });

  app.put('/api/automation/workflows/:id', requireLocalAuth, (req, res) => {
    const id = String(req.params.id ?? '');
    if (!/^[a-zA-Z0-9_-]+$/.test(id)) {
      res.status(400).json({ code: 'ERR_VALIDATION_FAILED', message: 'Invalid workflow ID.' });
      return;
    }
    try {
      res.json(hostEngine.updateWorkflow(id, req.body));
    } catch (err) {
      res.status(400).json({
        code: 'ERR_VALIDATION_FAILED',
        message: err instanceof Error ? err.message : 'Unable to update workflow.',
      });
    }
  });

  app.post('/api/automation/workflows/:id/pause', requireLocalAuth, (req, res) => {
    const id = String(req.params.id ?? '');
    if (!/^[a-zA-Z0-9_-]+$/.test(id)) {
      res.status(400).json({ code: 'ERR_VALIDATION_FAILED', message: 'Invalid workflow ID.' });
      return;
    }
    try {
      const paused = Boolean((req.body as Record<string, unknown>)?.paused);
      res.json(hostEngine.toggleWorkflowPause(id, paused));
    } catch (err) {
      res.status(404).json({
        code: 'ERR_VALIDATION_FAILED',
        message: err instanceof Error ? err.message : 'Workflow not found.',
      });
    }
  });

  app.delete('/api/automation/workflows/:id', requireLocalAuth, (req, res) => {
    const id = String(req.params.id ?? '');
    if (!/^[a-zA-Z0-9_-]+$/.test(id)) {
      res.status(400).json({ code: 'ERR_VALIDATION_FAILED', message: 'Invalid workflow ID.' });
      return;
    }
    const deleted = hostEngine.deleteWorkflow(id);
    if (!deleted) {
      res.status(404).json({ code: 'ERR_VALIDATION_FAILED', message: 'Workflow not found.' });
      return;
    }
    res.json({ deleted: true });
  });

  app.post('/api/automation/workflows/:id/run', requireLocalAuth, async (req, res) => {
    const id = String(req.params.id ?? '');
    if (!/^[a-zA-Z0-9_-]+$/.test(id)) {
      res.status(400).json({ code: 'ERR_VALIDATION_FAILED', message: 'Invalid workflow ID.' });
      return;
    }
    try {
      const sourceRaw = (req.body as Record<string, unknown>)?.triggerSource;
      const triggerSource =
        sourceRaw === 'trigger_match' || sourceRaw === 'suggestion' ? sourceRaw : 'manual';
      const run = await hostEngine.runWorkflow(id, triggerSource);
      res.json(run);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Workflow execution failed.';
      if (message.startsWith('ERR_EMERGENCY_STOP_ACTIVE')) {
        res.status(403).json({ code: 'ERR_EMERGENCY_STOP_ACTIVE', message });
        return;
      }
      if (message.startsWith('ERR_PERMISSION_DENIED')) {
        res.status(403).json({ code: 'ERR_PERMISSION_DENIED', message });
        return;
      }
      res.status(400).json({ code: 'ERR_VALIDATION_FAILED', message });
    }
  });

  app.get('/api/automation/runs', requireLocalAuth, (_req, res) => {
    res.json(hostEngine.listWorkflowRuns());
  });

  app.post('/api/automation/runs/:id/pause', requireLocalAuth, (req, res) => {
    const id = String(req.params.id ?? '');
    if (!/^[a-zA-Z0-9_-]+$/.test(id)) {
      res.status(400).json({ code: 'ERR_VALIDATION_FAILED', message: 'Invalid run ID.' });
      return;
    }
    try {
      res.json(hostEngine.pauseWorkflowRun(id));
    } catch (err) {
      res.status(400).json({
        code: 'ERR_VALIDATION_FAILED',
        message: err instanceof Error ? err.message : 'Unable to pause workflow run.',
      });
    }
  });

  app.post('/api/automation/runs/:id/resume', requireLocalAuth, async (req, res) => {
    const id = String(req.params.id ?? '');
    if (!/^[a-zA-Z0-9_-]+$/.test(id)) {
      res.status(400).json({ code: 'ERR_VALIDATION_FAILED', message: 'Invalid run ID.' });
      return;
    }
    try {
      res.json(await hostEngine.resumeWorkflowRun(id));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to resume workflow run.';
      if (message.startsWith('ERR_EMERGENCY_STOP_ACTIVE')) {
        res.status(403).json({ code: 'ERR_EMERGENCY_STOP_ACTIVE', message });
        return;
      }
      res.status(400).json({ code: 'ERR_VALIDATION_FAILED', message });
    }
  });

  app.post('/api/automation/runs/:id/cancel', requireLocalAuth, (req, res) => {
    const id = String(req.params.id ?? '');
    if (!/^[a-zA-Z0-9_-]+$/.test(id)) {
      res.status(400).json({ code: 'ERR_VALIDATION_FAILED', message: 'Invalid run ID.' });
      return;
    }
    try {
      res.json(hostEngine.cancelWorkflowRun(id));
    } catch (err) {
      res.status(404).json({
        code: 'ERR_VALIDATION_FAILED',
        message: err instanceof Error ? err.message : 'Workflow run not found.',
      });
    }
  });

  app.get('/api/automation/suggestions', requireLocalAuth, async (_req, res) => {
    try {
      res.json(await hostEngine.getProactiveSuggestions());
    } catch (err) {
      res.status(503).json({
        code: 'ERR_SIDECAR_UNAVAILABLE',
        message: err instanceof Error ? err.message : 'Proactive suggestion engine unavailable.',
      });
    }
  });

  // ==================== Phase 10: Secure Remote Access Routes ====================

  const handleRemoteError = (res: Response, err: unknown) => {
    const message = err instanceof Error ? err.message : 'Remote gateway request failed.';
    if (message.startsWith('ERR_AUTH_INVALID')) {
      res.status(401).json({ code: 'ERR_AUTH_INVALID', message });
      return;
    }
    if (message.startsWith('ERR_APPROVAL_EXPIRED')) {
      res.status(401).json({ code: 'ERR_APPROVAL_EXPIRED', message });
      return;
    }
    if (message.startsWith('ERR_EMERGENCY_STOP_ACTIVE')) {
      res.status(403).json({ code: 'ERR_EMERGENCY_STOP_ACTIVE', message });
      return;
    }
    if (message.startsWith('ERR_PERMISSION_DENIED')) {
      res.status(403).json({ code: 'ERR_PERMISSION_DENIED', message });
      return;
    }
    res.status(400).json({ code: 'ERR_VALIDATION_FAILED', message });
  };

  app.get('/api/remote/status', requireLocalAuth, (_req, res) => {
    res.json(hostEngine.getRemoteStatus());
  });

  app.put('/api/remote/config', requireLocalAuth, async (req, res) => {
    try {
      res.json(await hostEngine.updateRemoteConfig(req.body));
    } catch (err) {
      handleRemoteError(res, err);
    }
  });

  app.post('/api/remote/connect', requireLocalAuth, async (_req, res) => {
    try {
      res.json(await hostEngine.connectRemoteGateway());
    } catch (err) {
      handleRemoteError(res, err);
    }
  });

  app.post('/api/remote/disconnect', requireLocalAuth, (req, res) => {
    const reason =
      typeof req.body?.reason === 'string' && req.body.reason.trim()
        ? req.body.reason.trim().slice(0, 160)
        : 'Operator disconnected outbound remote gateway';
    res.json(hostEngine.emergencyDisconnectRemote(reason));
  });

  app.post('/api/remote/audit', requireLocalAuth, async (_req, res) => {
    try {
      res.json(await hostEngine.runRemotePostureAudit());
    } catch (err) {
      handleRemoteError(res, err);
    }
  });

  app.post('/api/remote/pairing/ticket', requireLocalAuth, (req, res) => {
    try {
      const scopes = Array.isArray(req.body?.scopes) ? req.body.scopes : undefined;
      res.status(201).json(hostEngine.createPairingTicket(scopes));
    } catch (err) {
      handleRemoteError(res, err);
    }
  });

  app.post('/api/remote/pairing/complete', (req, res) => {
    try {
      res.status(201).json(hostEngine.completeDevicePairing(req.body));
    } catch (err) {
      handleRemoteError(res, err);
    }
  });

  app.get('/api/remote/devices', requireLocalAuth, (_req, res) => {
    res.json(hostEngine.listPairedDevices());
  });

  app.delete('/api/remote/devices/:id', requireLocalAuth, (req, res) => {
    const id = String(req.params.id ?? '');
    if (!/^[a-zA-Z0-9_-]+$/.test(id)) {
      res.status(400).json({ code: 'ERR_VALIDATION_FAILED', message: 'Invalid device ID.' });
      return;
    }
    try {
      res.json(hostEngine.revokeRemoteDevice(id));
    } catch (err) {
      res.status(404).json({
        code: 'ERR_VALIDATION_FAILED',
        message: err instanceof Error ? err.message : 'Device not found.',
      });
    }
  });

  app.get('/api/remote/sessions', requireLocalAuth, (_req, res) => {
    res.json(hostEngine.listRemoteSessions());
  });

  app.delete('/api/remote/sessions/:id', requireLocalAuth, (req, res) => {
    const id = String(req.params.id ?? '');
    if (!/^[a-zA-Z0-9_-]+$/.test(id)) {
      res.status(400).json({ code: 'ERR_VALIDATION_FAILED', message: 'Invalid session ID.' });
      return;
    }
    try {
      res.json(hostEngine.revokeRemoteSession(id));
    } catch (err) {
      res.status(404).json({
        code: 'ERR_VALIDATION_FAILED',
        message: err instanceof Error ? err.message : 'Session not found.',
      });
    }
  });

  app.post('/api/remote/sessions/challenge', (req, res) => {
    try {
      res.json(hostEngine.createSessionChallenge(req.body));
    } catch (err) {
      handleRemoteError(res, err);
    }
  });

  app.post('/api/remote/sessions/open', (req, res) => {
    try {
      res.status(201).json(hostEngine.openRemoteSession(req.body));
    } catch (err) {
      handleRemoteError(res, err);
    }
  });

  app.post('/api/remote/gateway/command', async (req, res) => {
    const auth = req.headers.authorization;
    const rawToken = auth?.startsWith('Bearer ') ? auth.slice('Bearer '.length).trim() : '';
    try {
      res.json(await hostEngine.executeRemoteCommand(rawToken, req.body));
    } catch (err) {
      handleRemoteError(res, err);
    }
  });

  // ==================== Phase 11: Android Companion Push Alerts & Audio Routing ====================

  const authenticateCompanionOrLocal = (
    req: Request,
    res: Response
  ): { actor: string; deviceId: string } | null => {
    const auth = req.headers.authorization;
    const rawToken = auth?.startsWith('Bearer ') ? auth.slice('Bearer '.length).trim() : '';
    if (!rawToken) {
      res.status(401).json({ code: 'ERR_AUTH_INVALID', message: 'Missing bearer token.' });
      return null;
    }
    if (rawToken.startsWith('jrem_')) {
      try {
        const { device } = hostEngine.authenticateCompanionBearer(rawToken, 'status.read');
        return { actor: `remote:${device.deviceName}`, deviceId: device.id };
      } catch (err) {
        handleRemoteError(res, err);
        return null;
      }
    }
    const a = Buffer.from(rawToken, 'utf8');
    const b = Buffer.from(sessionToken, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      res.status(401).json({ code: 'ERR_AUTH_INVALID', message: 'Invalid host session token.' });
      return null;
    }
    return { actor: 'user:ui', deviceId: 'host-ui' };
  };

  app.get('/api/remote/companion/notifications', (req, res) => {
    const caller = authenticateCompanionOrLocal(req, res);
    if (!caller) return;
    res.json(hostEngine.listCompanionAlerts());
  });

  app.post('/api/remote/companion/notifications/:id/ack', (req, res) => {
    const caller = authenticateCompanionOrLocal(req, res);
    if (!caller) return;
    const id = String(req.params.id ?? '');
    if (!/^[a-zA-Z0-9_-]+$/.test(id)) {
      res.status(400).json({ code: 'ERR_VALIDATION_FAILED', message: 'Invalid alert ID.' });
      return;
    }
    try {
      res.json(hostEngine.acknowledgeCompanionAlert(id, caller.deviceId));
    } catch (err) {
      res.status(404).json({
        code: 'ERR_VALIDATION_FAILED',
        message: err instanceof Error ? err.message : 'Companion alert not found.',
      });
    }
  });

  app.get('/api/remote/companion/audio-route', (req, res) => {
    const caller = authenticateCompanionOrLocal(req, res);
    if (!caller) return;
    res.json(hostEngine.getCompanionAudioRoute());
  });

  app.put('/api/remote/companion/audio-route', async (req, res) => {
    const caller = authenticateCompanionOrLocal(req, res);
    if (!caller) return;
    try {
      res.json(await hostEngine.updateCompanionAudioRoute(req.body, caller.actor));
    } catch (err) {
      handleRemoteError(res, err);
    }
  });

  app.get('/api/remote/companion/events', (req, res) => {
    const caller = authenticateCompanionOrLocal(req, res);
    if (!caller) return;

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const writeEvent = (evt: unknown) => {
      res.write(`data: ${JSON.stringify(evt)}\n\n`);
    };

    writeEvent({
      type: 'connected',
      timestamp: new Date().toISOString(),
      payload: {
        actor: caller.actor,
        pendingAlerts: hostEngine.listCompanionAlerts().filter((a) => a.status === 'PENDING').length,
        audioRoute: hostEngine.getCompanionAudioRoute(),
      },
    });

    const unsubscribe = hostEngine.subscribeCompanionEvents(writeEvent);
    const keepalive = setInterval(() => {
      res.write(': keepalive\n\n');
    }, 20_000);

    req.on('close', () => {
      clearInterval(keepalive);
      unsubscribe();
      res.end();
    });
  });

  // Phase 12: Profiler, Red-Team Security Audit, Backup Snapshot & Release Readiness
  app.get('/api/system/profiler', requireLocalAuth, async (_req, res) => {
    try {
      res.json(await hostEngine.getProfilerSnapshot());
    } catch (err) {
      res.status(500).json({
        code: 'ERR_PROFILER_FAILED',
        message: err instanceof Error ? err.message : 'Unable to collect profiler telemetry.',
      });
    }
  });

  app.post('/api/security/audit', requireLocalAuth, async (_req, res) => {
    try {
      res.json(await hostEngine.runFullSecurityAudit());
    } catch (err) {
      res.status(500).json({
        code: 'ERR_AUDIT_FAILED',
        message: err instanceof Error ? err.message : 'Security audit execution failed.',
      });
    }
  });

  app.post('/api/system/backup', requireLocalAuth, (_req, res) => {
    try {
      res.json(hostEngine.createStateBackupSnapshot());
    } catch (err) {
      res.status(400).json({
        code: 'ERR_BACKUP_FAILED',
        message: err instanceof Error ? err.message : 'State backup snapshot failed.',
      });
    }
  });

  app.get('/api/release/readiness', requireLocalAuth, (_req, res) => {
    res.json(hostEngine.getReleaseReadiness());
  });

  // ==================== Global System-Wide Voice & Gesture Routes (All Auth Protected) ====================

  app.get('/api/system/global-controls', requireLocalAuth, (_req, res) => {
    res.json(hostEngine.getGlobalControls());
  });

  app.put('/api/system/global-controls', requireLocalAuth, async (req, res) => {
    try {
      const updated = await hostEngine.updateGlobalControls(req.body);
      res.json(updated);
    } catch (err) {
      res.status(400).json({
        code: 'ERR_VALIDATION_FAILED',
        message: err instanceof Error ? err.message : 'Invalid global control settings.',
      });
    }
  });

  app.get('/api/system/background-services', requireLocalAuth, (_req, res) => {
    res.json(hostEngine.getBackgroundServicesSnapshot());
  });

  app.post('/api/system/lifecycle', requireLocalAuth, (req, res) => {
    const phase = req.body?.phase === 'BACKGROUND_TRAY' ? 'BACKGROUND_TRAY' : 'FOREGROUND';
    res.json(hostEngine.setLifecyclePhase(phase));
  });

  app.post('/api/system/shutdown', requireLocalAuth, async (req, res) => {
    const reason =
      typeof req.body?.reason === 'string' && req.body.reason.trim()
        ? req.body.reason.trim().slice(0, 160)
        : 'Operator requested full JARVIS exit & hardware shutdown';
    res.json(await hostEngine.shutdownHost(reason));
  });

  app.get('/api/desktop/active-context', requireLocalAuth, async (_req, res) => {
    res.json(await hostEngine.getActiveWindowContext());
  });

  app.post('/api/command/route', requireLocalAuth, async (req, res) => {
    try {
      const result = await hostEngine.routeGlobalCommand(req.body);
      res.json(result);
    } catch (err) {
      res.status(400).json({
        code: 'ERR_VALIDATION_FAILED',
        message: err instanceof Error ? err.message : 'Command routing failed.',
      });
    }
  });

  app.post('/api/voice/device-event', requireLocalAuth, async (req, res) => {
    try {
      const snap = await hostEngine.reportVoiceDeviceEvent(req.body);
      res.json(snap);
    } catch (err) {
      res.status(400).json({
        code: 'ERR_VALIDATION_FAILED',
        message: err instanceof Error ? err.message : 'Invalid voice device event payload.',
      });
    }
  });

  const cwdDist = path.resolve(process.cwd(), 'dist');
  const dirDist = path.resolve(import.meta.dirname, 'dist');
  const distDir = fs.existsSync(cwdDist) ? cwdDist : dirDist;
  const distIndexPath = path.join(distDir, 'index.html');
  const hasBuiltClient = fs.existsSync(distIndexPath);
  const isProd =
    process.env.NODE_ENV !== 'development' &&
    (process.env.NODE_ENV === 'production' || Boolean(process.env.K_SERVICE)) &&
    hasBuiltClient;

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(distIndexPath);
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`JARVIS Host Bridge listening on http://0.0.0.0:${PORT}`);
  });

  // Boot Python sidecar concurrently so HTTP health checks pass immediately even if Python is absent
  void hostEngine.startSidecar().catch(() => undefined);

  process.on('SIGINT', () => {
    hostEngine.stopSidecar();
    process.exit(0);
  });
}

startServer().catch((err) => {
  console.error('Failed to start JARVIS Host Bridge:', err);
  process.exit(1);
});
