import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatCoordinate,
  haversineMeters,
  isValidLatLng,
  isWithinRadius,
} from '../utils/geo';

describe('Shared Geo & Geofencing Utils', () => {
  const sudirman = { lat: -6.208763, lng: 106.845599 };

  it('haversineMeters returns 0m for identical points and accurate meters nearby', () => {
    assert.equal(haversineMeters(sudirman, sudirman), 0);

    const nearby = { lat: -6.207763, lng: 106.845599 };
    const dist = haversineMeters(sudirman, nearby);
    assert.ok(dist > 105 && dist < 118, `expected ~111m, got ${dist}`);
  });

  it('isWithinRadius validates geofence boundary cleanly', () => {
    const inside = { lat: -6.2088, lng: 106.8456 };
    const outside = { lat: -6.22, lng: 106.8456 };
    assert.equal(isWithinRadius(inside, sudirman, 100), true);
    assert.equal(isWithinRadius(outside, sudirman, 150), false);
  });

  it('isValidLatLng and formatCoordinate validate and format coordinates', () => {
    assert.equal(isValidLatLng(sudirman), true);
    assert.equal(isValidLatLng({ lat: 95, lng: 106 }), false);
    assert.equal(isValidLatLng({ lat: -6, lng: 185 }), false);
    assert.equal(isValidLatLng({ lat: Number.NaN, lng: 106 }), false);
    assert.equal(formatCoordinate(sudirman, 4), '-6.2088, 106.8456');
  });
});
