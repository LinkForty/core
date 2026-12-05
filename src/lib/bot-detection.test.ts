import { describe, it, expect, afterEach } from 'vitest';
import { classifyBot, edgeBotSignal, isForgedIosUserAgent, isSdkRequest } from './bot-detection.js';

const CHROME = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

describe('classifyBot', () => {
  it('flags known crawlers/scrapers by user-agent', () => {
    expect(classifyBot('Googlebot/2.1 (+http://www.google.com/bot.html)', 'GET')).toEqual({ isBot: true, reason: 'ua' });
    expect(classifyBot('facebookexternalhit/1.1', 'GET').isBot).toBe(true);
    expect(classifyBot('curl/8.4.0', 'GET').isBot).toBe(true);
  });

  it('does not flag a normal browser', () => {
    expect(classifyBot(CHROME, 'GET')).toEqual({ isBot: false, reason: null });
  });

  it('flags HEAD/OPTIONS as non-human, case-insensitively', () => {
    expect(classifyBot(CHROME, 'HEAD')).toEqual({ isBot: true, reason: 'method' });
    expect(classifyBot(CHROME, 'options')).toEqual({ isBot: true, reason: 'method' });
  });

  it('honors the edge signal with highest authority', () => {
    // Edge wins even for a normal browser UA on a GET.
    expect(classifyBot(CHROME, 'GET', true)).toEqual({ isBot: true, reason: 'edge' });
    // An explicit false edge signal does not override real UA/method detection.
    expect(classifyBot('Googlebot/2.1', 'GET', false)).toEqual({ isBot: true, reason: 'ua' });
  });

  it('does not flag an SDK request by its HTTP library user-agent', () => {
    expect(classifyBot('okhttp/4.12.0', 'GET')).toEqual({ isBot: true, reason: 'ua' });
    expect(classifyBot('okhttp/4.12.0', 'GET', undefined, true)).toEqual({ isBot: false, reason: null });
    expect(classifyBot('okhttp/5.5.0', 'GET', undefined, true).isBot).toBe(false);
  });

  it('still applies the method and edge signals to SDK requests', () => {
    expect(classifyBot('okhttp/4.12.0', 'HEAD', undefined, true)).toEqual({ isBot: true, reason: 'method' });
    expect(classifyBot('okhttp/4.12.0', 'GET', true, true)).toEqual({ isBot: true, reason: 'edge' });
  });

  it('handles a missing/empty user-agent', () => {
    expect(classifyBot(undefined, 'GET')).toEqual({ isBot: false, reason: null });
    expect(classifyBot('', 'GET').isBot).toBe(false);
  });

  it('flags a forged iOS user agent, but not for SDK requests', () => {
    expect(classifyBot(FORGED_IOS, 'GET')).toEqual({ isBot: true, reason: 'forged_ua' });
    expect(classifyBot(FORGED_IOS, 'GET', undefined, true)).toEqual({ isBot: false, reason: null });
    expect(classifyBot(IOS_SAFARI, 'GET')).toEqual({ isBot: false, reason: null });
  });
});

const FORGED_IOS =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 15_3_1 like Mac OS X) AppleWebKit/567.3.16 (KHTML, like Gecko) Version/15.3 Mobile/15E148 Snapchat/11.16.0.29 (like Safari/567.3, panda)';
const IOS_SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';
const iosUa = (os: string, webkit: string) =>
  `Mozilla/5.0 (iPhone; CPU iPhone OS ${os} like Mac OS X) AppleWebKit/${webkit} (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1`;

describe('isForgedIosUserAgent', () => {
  it('flags iOS 12+ with a WebKit older than any real iOS browser sends', () => {
    expect(isForgedIosUserAgent(FORGED_IOS)).toBe(true);
    expect(isForgedIosUserAgent(iosUa('18_0', '604.1.38'))).toBe(true);
    expect(isForgedIosUserAgent(iosUa('12_0', '500.1.30'))).toBe(true);
    expect(
      isForgedIosUserAgent(
        'Mozilla/5.0 (iPad; CPU OS 16_0 like Mac OS X) AppleWebKit/588.3.16 (KHTML, like Gecko) Mobile/15E148'
      )
    ).toBe(true);
  });

  it('does not flag real iOS browsers', () => {
    expect(isForgedIosUserAgent(IOS_SAFARI)).toBe(false);
    expect(
      isForgedIosUserAgent(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Snapchat/12.53.0.40 (like Safari/8616.1.27.11.3, panda)'
      )
    ).toBe(false);
    expect(
      isForgedIosUserAgent(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/123.0.6312.52 Mobile/15E148 Safari/604.1'
      )
    ).toBe(false);
  });

  it('treats any newer WebKit as genuine', () => {
    expect(isForgedIosUserAgent(iosUa('18_0', '605.1.16'))).toBe(false);
    expect(isForgedIosUserAgent(iosUa('18_0', '606.1.1'))).toBe(false);
    expect(isForgedIosUserAgent(iosUa('26_0', '700.0.0'))).toBe(false);
  });

  it('leaves iOS before 12 alone, where WebKit 604 and older were real', () => {
    expect(isForgedIosUserAgent(iosUa('11_2', '604.4.7'))).toBe(false);
    expect(isForgedIosUserAgent(iosUa('10_3', '602.1.50'))).toBe(false);
  });

  it('does not match non-iOS or incomplete user agents', () => {
    expect(isForgedIosUserAgent(undefined)).toBe(false);
    expect(isForgedIosUserAgent('')).toBe(false);
    // iPadOS in desktop mode
    expect(
      isForgedIosUserAgent(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15'
      )
    ).toBe(false);
    expect(isForgedIosUserAgent(CHROME)).toBe(false);
    expect(isForgedIosUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) Mobile/15E148')).toBe(false);
    expect(isForgedIosUserAgent('Mozilla/5.0 (iPhone) AppleWebKit/500.1 (KHTML, like Gecko)')).toBe(false);
  });
});

describe('isSdkRequest', () => {
  it('is true when X-LinkForty-SDK names an SDK', () => {
    expect(isSdkRequest({ 'x-linkforty-sdk': 'android/1.4.0' })).toBe(true);
    expect(isSdkRequest({ 'x-linkforty-sdk': ['react-native/1.6.2'] })).toBe(true);
  });

  it('is false when the header is missing or empty', () => {
    expect(isSdkRequest({})).toBe(false);
    expect(isSdkRequest({ 'x-linkforty-sdk': '' })).toBe(false);
    expect(isSdkRequest({ 'x-linkforty-sdk': '  ' })).toBe(false);
  });
});

describe('edgeBotSignal', () => {
  afterEach(() => {
    delete process.env.TRUST_EDGE_BOT_HEADER;
  });

  it('is ignored unless TRUST_EDGE_BOT_HEADER=true', () => {
    expect(edgeBotSignal('1')).toBeUndefined();
  });

  it('parses the header only when trusted', () => {
    process.env.TRUST_EDGE_BOT_HEADER = 'true';
    expect(edgeBotSignal('1')).toBe(true);
    expect(edgeBotSignal('true')).toBe(true);
    expect(edgeBotSignal('TRUE')).toBe(true);
    expect(edgeBotSignal('0')).toBe(false);
    expect(edgeBotSignal(['1'])).toBe(true);
    expect(edgeBotSignal(undefined)).toBeUndefined();
  });
});
