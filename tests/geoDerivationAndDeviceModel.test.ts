import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  deriveTopGeographiesFromRankings,
  parseInternetUsersMillions,
} from '../src/lib/geoDerivation';
import { getSiteDetails } from '../src/app/data/details';
import { SITES } from '../src/app/data/sites';

describe('Internet user parsing & country ranking geography derivation (geoDerivation.ts)', () => {
  it('parses million, billion, k, and missing strings deterministically', () => {
    assert.equal(parseInternetUsersMillions('311 million'), 311);
    assert.equal(parseInternetUsersMillions('1.09 billion'), 1090);
    assert.equal(parseInternetUsersMillions('67M'), 67);
    assert.equal(parseInternetUsersMillions('500k'), 0.5);
    assert.equal(parseInternetUsersMillions(undefined), 15);
    assert.equal(parseInternetUsersMillions(''), 15);
  });

  it('returns empty list for empty inputs and caps single-country share at 85%', () => {
    assert.deepEqual(deriveTopGeographiesFromRankings([]), []);

    const single = deriveTopGeographiesFromRankings([
      { cfCode: 'JP', name: 'Japan', rank: 15, internetUsers: '109 million' },
    ]);
    assert.equal(single.length, 1);
    assert.equal(single[0].country, 'Japan');
    assert.equal(single[0].percentage <= 85, true);
  });

  it('orders multi-country and regional platforms accurately and keeps total <= 100%', () => {
    const meli = deriveTopGeographiesFromRankings([
      { cfCode: 'BR', name: 'Brazil', rank: 12, internetUsers: '165 million' },
      { cfCode: 'MX', name: 'Mexico', rank: 10, internetUsers: '107 million' },
      { cfCode: 'AR', name: 'Argentina', rank: 10, internetUsers: '40 million' },
      { cfCode: 'CO', name: 'Colombia', rank: 12, internetUsers: '40 million' },
      { cfCode: 'CL', name: 'Chile', rank: 8, internetUsers: '17 million' },
      { cfCode: 'PE', name: 'Peru', rank: 14, internetUsers: '25 million' },
    ]);

    assert.equal(meli.length, 5);
    assert.equal(meli[0].country, 'Brazil');
    assert.equal(meli[1].country, 'Mexico');
    const sum = meli.reduce((acc, g) => acc + g.percentage, 0);
    assert.equal(sum <= 100, true);
    assert.equal(meli[0].percentage >= meli[1].percentage, true);

    const globalX = deriveTopGeographiesFromRankings([
      { cfCode: 'US', name: 'United States', rank: 8, internetUsers: '311 million' },
      { cfCode: 'IN', name: 'India', rank: 18, internetUsers: '900 million' },
      { cfCode: 'BR', name: 'Brazil', rank: 7, internetUsers: '165 million' },
      { cfCode: 'JP', name: 'Japan', rank: 9, internetUsers: '109 million' },
      { cfCode: 'ID', name: 'Indonesia', rank: 16, internetUsers: '212 million' },
      { cfCode: 'GB', name: 'United Kingdom', rank: 11, internetUsers: '67 million' },
    ]);

    assert.equal(globalX.length, 5);
    assert.equal(globalX.some((g) => g.country === 'United States'), true);
    assert.equal(globalX.some((g) => g.country === 'India'), true);
    assert.equal(globalX[0].percentage < 100, true);
  });
});

describe('Sector-calibrated PTI model device splits (details.ts)', () => {
  it('assigns realistic mobile-first vs desktop-first shares and provenance flags', () => {
    const xSite = SITES.find((s) => s.id === 'x');
    const githubSite = SITES.find((s) => s.id === 'github');
    const chatgptSite = SITES.find((s) => s.id === 'chatgpt');

    assert.ok(xSite && githubSite && chatgptSite);

    const xDetails = getSiteDetails(xSite);
    assert.equal(xDetails.desktopShare >= 16 && xDetails.desktopShare <= 28, true);
    assert.equal(xDetails.mobileShare >= 72 && xDetails.mobileShare <= 84, true);
    assert.equal(xDetails.desktopShare + xDetails.mobileShare, 100);
    assert.equal(xDetails.geoSource, 'model');
    assert.equal(xDetails.historySource, 'model');

    const githubDetails = getSiteDetails(githubSite);
    assert.equal(githubDetails.desktopShare >= 72 && githubDetails.desktopShare <= 86, true);
    assert.equal(githubDetails.desktopShare + githubDetails.mobileShare, 100);

    const chatgptDetails = getSiteDetails(chatgptSite);
    assert.equal(chatgptDetails.desktopShare >= 54 && chatgptDetails.desktopShare <= 70, true);
    assert.equal(chatgptDetails.desktopShare + chatgptDetails.mobileShare, 100);
  });
});

