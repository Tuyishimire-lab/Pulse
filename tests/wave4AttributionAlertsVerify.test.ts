import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeWikiSpikePct,
  synthesizeMoveAttribution,
} from '../src/lib/moveAttribution';
import {
  evaluateAlertMatches,
  formatWebhookPayload,
  maskWebhookUrl,
  validateWebhookTarget,
} from '../src/lib/watchlistAlerts';
import {
  buildVerificationInstructions,
  matchesDnsTxtAnswers,
  matchesHtmlMetaTag,
  matchesWellKnownBody,
} from '../src/lib/domainVerification';

describe('Wave 4A: Why It Moved attribution (moveAttribution.ts)', () => {
  it('computes Wikipedia trailing 7d vs prior 21d spike percentages accurately', () => {
    const views = [...Array(21).fill(1000), ...Array(7).fill(1450)];
    assert.equal(computeWikiSpikePct(views), 45);
    assert.equal(computeWikiSpikePct([1000, 1200]), null);
  });

  it('synthesizes correlated multi-signal and AI policy shift events and skips steady sites', () => {
    const multi = synthesizeMoveAttribution({
      siteId: 'claude',
      siteName: 'Claude',
      rankDelta: 4,
      currentRank: 44,
      wikiSpikePct: 38.2,
      recentPolicyChanges: ['ClaudeBot changed blocked -> allowed'],
      detectedAt: '2026-12-03T12:00:00Z',
    });
    assert.ok(multi);
    assert.equal(multi.categoryTag, 'Multi-Signal Shift');
    assert.equal(multi.confidence, 'high');
    assert.equal(multi.evidenceSignals.length, 3);

    const steady = synthesizeMoveAttribution({
      siteId: 'google',
      siteName: 'Google',
      rankDelta: 0,
      currentRank: 1,
      wikiSpikePct: 4.1,
      recentPolicyChanges: [],
    });
    assert.equal(steady, null);
  });
});

describe('Wave 4B: SSRF-safe Watchlists & Webhooks (watchlistAlerts.ts)', () => {
  it('blocks insecure HTTP, localhost, private IPs, and mismatched Slack/Discord domains', () => {
    assert.equal(validateWebhookTarget('webhook', 'http://example.com/hook').valid, false);
    assert.equal(validateWebhookTarget('webhook', 'https://127.0.0.1/hook').valid, false);
    assert.equal(validateWebhookTarget('webhook', 'https://169.254.169.254/latest').valid, false);
    assert.equal(validateWebhookTarget('webhook', 'https://localhost:8443/hook').valid, false);
    assert.equal(validateWebhookTarget('slack', 'https://evil.com/services/T0/B0/X').valid, false);
    assert.equal(validateWebhookTarget('discord', 'https://hooks.slack.com/services/T0/B0/X').valid, false);

    const okSlack = validateWebhookTarget('slack', 'https://hooks.slack.com/services/T00/B00/SECRET123');
    assert.equal(okSlack.valid, true);
    assert.equal(maskWebhookUrl(okSlack.normalizedUrl!), 'https://hooks.slack.com/services/T00/***');

    const okDiscord = validateWebhookTarget('discord', 'https://discord.com/api/webhooks/123456/token');
    assert.equal(okDiscord.valid, true);
  });

  it('formats Slack Block Kit & Discord embeds and evaluates watched target triggers', () => {
    const ev = synthesizeMoveAttribution({
      siteId: 'chatgpt',
      siteName: 'ChatGPT',
      rankDelta: 4,
      currentRank: 5,
      wikiSpikePct: 28,
    })!;

    const matches = evaluateAlertMatches(
      {
        watchedTargets: ['chatgpt', 'github'],
        triggerRankDelta: 3,
        triggerAiPolicy: true,
        triggerOutage: true,
      },
      [ev]
    );
    assert.equal(matches.length, 1);

    const slack = formatWebhookPayload('slack', 'AI Team', matches);
    assert.ok(Array.isArray(slack.blocks));
    const discord = formatWebhookPayload('discord', 'AI Team', matches);
    assert.ok(Array.isArray(discord.embeds));
  });
});

describe('Wave 4C: Pulse Verified domain ownership matchers (domainVerification.ts)', () => {
  it('generates instructions and validates DNS TXT, .well-known, and both HTML meta attribute orders', () => {
    const token = 'deadbeef12345678';
    const inst = buildVerificationInstructions('mistral.ai', token);
    assert.equal(inst.dns_txt.target, '_pulse-verify.mistral.ai');
    assert.equal(inst.well_known.target, 'https://mistral.ai/.well-known/pulse-verify.txt');

    assert.equal(
      matchesDnsTxtAnswers([{ data: '"pulse-verify=deadbeef12345678"' }], token),
      true
    );
    assert.equal(matchesDnsTxtAnswers([{ data: '"pulse-verify=wrong"' }], token), false);

    assert.equal(
      matchesWellKnownBody(200, `# pulse verify\npulse-verify=${token}\n`, token),
      true
    );
    assert.equal(matchesWellKnownBody(404, `pulse-verify=${token}`, token), false);

    assert.equal(
      matchesHtmlMetaTag(
        200,
        `<html><head><meta name="pulse-site-verification" content="pulse-verify=${token}" /></head></html>`,
        token
      ),
      true
    );
    assert.equal(
      matchesHtmlMetaTag(
        200,
        `<html><head><meta content="pulse-verify=${token}" name="pulse-site-verification"></head></html>`,
        token
      ),
      true
    );
    assert.equal(
      matchesHtmlMetaTag(
        200,
        `<html><head><meta name="pulse-site-verification" content="pulse-verify=wrong" /></head></html>`,
        token
      ),
      false
    );
  });
});

