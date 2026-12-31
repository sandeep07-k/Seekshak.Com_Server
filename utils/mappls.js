// Server-side Mappls (MapmyIndia) REST API helper
// Keeps OAuth credentials and REST keys strictly on the backend (never exposed to browser)

let cachedToken = null;
let cachedTokenExpiresAt = 0;

const hasOAuthCreds = () =>
  Boolean(process.env.MAPPLS_CLIENT_ID && process.env.MAPPLS_CLIENT_SECRET);

const hasRestKey = () => Boolean(process.env.MAPPLS_REST_API_KEY);

const isMapplsConfigured = () => hasOAuthCreds() || hasRestKey();

const getAccessToken = async () => {
  if (!hasOAuthCreds()) return null;

  const now = Date.now();
  if (cachedToken && now < cachedTokenExpiresAt - 60_000) {
    return cachedToken;
  }

  const body = new URLSearchParams({
    grant_type: "client_credentials",
    client_id: process.env.MAPPLS_CLIENT_ID,
    client_secret: process.env.MAPPLS_CLIENT_SECRET,
  });

  const res = await fetch("https://outpost.mappls.com/api/security/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Mappls OAuth failed (${res.status}): ${text}`);
  }

  const data = await res.json();
  cachedToken = data.access_token;
  cachedTokenExpiresAt = now + (Number(data.expires_in) || 3600) * 1000;
  return cachedToken;
};

const titleCase = (s) =>
  String(s || "")
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());

const isGenericStreet = (value) => {
  const v = String(value || "").trim().toLowerCase();
  return !v || v === "unnamed road" || v === "unknown road";
};

const cleanCityName = (value) =>
  String(value || "")
    .trim()
    .replace(/\s+district$/i, "")
    .trim();

const normalizeMapplsAddress = (item = {}, fallbackLat, fallbackLon) => {
  const cleanStreet = isGenericStreet(item.street) ? "" : item.street.trim();
  const subSubLocality = String(item.subSubLocality || "").trim();
  const subLocality = String(item.subLocality || "").trim();
  const locality = String(item.locality || "").trim();
  const village = String(item.village || "").trim();
  const subDistrict = String(item.subDistrict || "").trim();
  const poi = String(item.poi || "").trim();

  // Best human-readable neighborhood/sublocality (matches Android LocationHelper.kt)
  const sublocality = subSubLocality || subLocality || village || poi || cleanStreet || "";

  // Keep area as the actual locality/village (do NOT overwrite with broad subDistrict like "Maner")
  const area = locality || subLocality || village || poi || cleanStreet || subDistrict || "";

  // Strip trailing " District" (e.g. "Patna District" -> "Patna")
  const city = cleanCityName(item.city || item.district || subDistrict || "");
  const state = String(item.state || "").trim();
  const pincode = String(item.pincode || "").trim();
  const country = String(item.area || "India").trim();

  return {
    provider: "mappls",
    sublocality,
    area,
    city,
    state,
    pincode,
    country: country.toLowerCase() === "india" ? "India" : country,
    formattedAddress: item.formatted_address || item.placeAddress || "",
    latitude: item.lat !== undefined ? Number(item.lat) : fallbackLat,
    longitude: item.lng !== undefined ? Number(item.lng) : fallbackLon,
  };
};

// Reverse geocode via Mappls (with Photon/Nominatim fallback if Mappls keys aren't set)
const reverseGeocode = async ({ lat, lon }) => {
  if (isMapplsConfigured()) {
    try {
      const candidates = [];
      if (hasRestKey()) {
        const key = encodeURIComponent(process.env.MAPPLS_REST_API_KEY);
        // Latest Mappls static-key endpoint first
        candidates.push({
          url: `https://search.mappls.com/search/address/rev-geocode?access_token=${key}&lat=${encodeURIComponent(
            lat
          )}&lng=${encodeURIComponent(lon)}`,
          headers: {},
        });
        // Legacy static-key endpoint fallback for older keys
        candidates.push({
          url: `https://apis.mappls.com/advancedmaps/v1/${key}/rev_geocode?lat=${encodeURIComponent(
            lat
          )}&lng=${encodeURIComponent(lon)}`,
          headers: {},
        });
      } else {
        const token = await getAccessToken();
        candidates.push({
          url: `https://search.mappls.com/search/address/rev-geocode?lat=${encodeURIComponent(
            lat
          )}&lng=${encodeURIComponent(lon)}`,
          headers: { Authorization: `Bearer ${token}` },
        });
      }

      let lastErr;
      for (const reqCfg of candidates) {
        const res = await fetch(reqCfg.url, { headers: reqCfg.headers });
        if (!res.ok) {
          lastErr = new Error(`Mappls rev_geocode failed (${res.status})`);
          continue;
        }
        const data = await res.json();
        const first = data?.results?.[0];
        if (first) {
          return normalizeMapplsAddress(first, Number(lat), Number(lon));
        }
      }
      if (lastErr) throw lastErr;
    } catch (err) {
      console.warn("Mappls reverse geocode error, falling back:", err.message);
    }
  }

  // Fallback 1: Photon (better Indian city mapping than Nominatim)
  try {
    const res = await fetch(
      `https://photon.komoot.io/reverse?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`
    );
    if (res.ok) {
      const data = await res.json();
      const p = data?.features?.[0]?.properties || {};
      const area = titleCase(p.suburb || p.locality || p.street || p.name || "");
      const city = p.city || p.town || p.village || p.district || "";
      if (city || area) {
        return {
          provider: "photon",
          sublocality: "",
          area,
          city,
          state: p.state || "",
          pincode: p.postcode || "",
          country: p.country || "India",
          formattedAddress: [p.name, p.street, city, p.state, p.postcode].filter(Boolean).join(", "),
          latitude: Number(lat),
          longitude: Number(lon),
        };
      }
    }
  } catch {
    // fall through to Nominatim
  }

  // Fallback 2: Nominatim
  const res = await fetch(
    `https://nominatim.openstreetmap.org/reverse?format=json&lat=${encodeURIComponent(
      lat
    )}&lon=${encodeURIComponent(lon)}`,
    { headers: { "User-Agent": "Seekshak.com/2.0" } }
  );
  if (!res.ok) {
    throw new Error("Unable to resolve location address");
  }
  const data = await res.json();
  const addr = data?.address || {};
  return {
    provider: "nominatim",
    sublocality: "",
    area: titleCase(addr.suburb || addr.neighbourhood || addr.locality || addr.road || ""),
    city:
      addr.country_code === "in"
        ? addr.state_district || addr.city || addr.town || addr.village || addr.county || ""
        : addr.city || addr.town || addr.village || addr.state_district || addr.county || "",
    state: addr.state || "",
    pincode: addr.postcode || "",
    country: addr.country || "India",
    formattedAddress: data?.display_name || "",
    latitude: Number(lat),
    longitude: Number(lon),
  };
};

// Place / street / chauraha autosuggest (Mappls first, Photon fallback)
const searchPlaces = async ({ query, lat, lon }) => {
  const q = String(query || "").trim();
  if (q.length < 2) return { provider: isMapplsConfigured() ? "mappls" : "photon", suggestions: [] };

  if (hasOAuthCreds() || hasRestKey()) {
    try {
      const qs = new URLSearchParams({ query: q, region: "IND" });
      if (lat !== undefined && lon !== undefined && Number.isFinite(Number(lat)) && Number.isFinite(Number(lon))) {
        qs.set("location", `${lat},${lon}`);
      }
      const headers = {};
      let url = `https://atlas.mappls.com/api/places/search/json?${qs.toString()}`;
      if (hasOAuthCreds()) {
        const token = await getAccessToken();
        headers.Authorization = `Bearer ${token}`;
      } else {
        qs.set("access_token", process.env.MAPPLS_REST_API_KEY);
        url = `https://atlas.mappls.com/api/places/search/json?${qs.toString()}`;
      }

      const res = await fetch(url, { headers });
      if (!res.ok) throw new Error(`Mappls autosuggest failed (${res.status})`);
      const data = await res.json();
      const raw = data?.suggestedLocations || [];

      const suggestions = raw.slice(0, 8).map((item) => {
        const addrParts = String(item.placeAddress || "")
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        return {
          provider: "mappls",
          eLoc: item.eLoc || "",
          placeName: item.placeName || "",
          placeAddress: item.placeAddress || "",
          area: item.placeName || addrParts[0] || "",
          city: item.addressTokens?.city || item.addressTokens?.district || "",
          state: item.addressTokens?.state || "",
          pincode: item.addressTokens?.pincode || "",
          country: "India",
          latitude: item.latitude !== undefined ? Number(item.latitude) : null,
          longitude: item.longitude !== undefined ? Number(item.longitude) : null,
        };
      });

      return { provider: "mappls", suggestions };
    } catch (err) {
      console.warn("Mappls autosuggest error, falling back:", err.message);
    }
  }

  // Fallback: Photon search (restricted to India results only)
  const qs = new URLSearchParams({ q, limit: "12", lang: "en" });
  if (lat !== undefined && lon !== undefined && Number.isFinite(Number(lat)) && Number.isFinite(Number(lon))) {
    qs.set("lat", String(lat));
    qs.set("lon", String(lon));
  }
  const res = await fetch(`https://photon.komoot.io/api/?${qs.toString()}`);
  if (!res.ok) return { provider: "photon", suggestions: [] };
  const data = await res.json();
  const suggestions = (data?.features || [])
    .filter((f) => String(f.properties?.countrycode || "").toUpperCase() === "IN")
    .slice(0, 6)
    .map((f) => {
    const p = f.properties || {};
    const [fLon, fLat] = f.geometry?.coordinates || [];
    const city = p.city || p.town || p.village || p.district || "";
    const area = titleCase(p.name || p.suburb || p.street || "");
    return {
      provider: "photon",
      eLoc: "",
      placeName: p.name || area,
      placeAddress: [p.street, p.district, city, p.state, p.postcode].filter(Boolean).join(", "),
      area,
      city,
      state: p.state || "",
      pincode: p.postcode || "",
      country: p.country || "India",
      latitude: fLat !== undefined ? Number(fLat) : null,
      longitude: fLon !== undefined ? Number(fLon) : null,
    };
  });

  return { provider: "photon", suggestions };
};

// Resolve a Mappls eLoc (place ID) to exact coordinates & address components
const resolveEloc = async (eloc) => {
  const clean = String(eloc || "").trim();
  if (!clean) throw new Error("eLoc is required");
  if (!hasOAuthCreds() && !hasRestKey()) {
    throw new Error("Mappls credentials are not configured");
  }

  const headers = {};
  let url = `https://explore.mappls.com/apis/O2O/entity/${encodeURIComponent(clean)}`;
  if (hasOAuthCreds()) {
    const token = await getAccessToken();
    headers.Authorization = `Bearer ${token}`;
  } else {
    url += `?access_token=${encodeURIComponent(process.env.MAPPLS_REST_API_KEY)}`;
  }

  const res = await fetch(url, { headers });
  if (!res.ok) {
    throw new Error(`Mappls eLoc lookup failed (${res.status})`);
  }
  const d = await res.json();
  return {
    provider: "mappls",
    eLoc: d.eloc || clean,
    area: d.name || d.subLocality || d.locality || "",
    sublocality: d.subLocality || d.locality || "",
    city: d.city || d.district || "",
    state: d.state || "",
    pincode: d.pincode || "",
    country: "India",
    formattedAddress: d.address || "",
    latitude: d.latitude !== undefined ? Number(d.latitude) : null,
    longitude: d.longitude !== undefined ? Number(d.longitude) : null,
  };
};

// Forward-geocode a manually typed Indian address (Area / City / State) into private [lat, lon]
// Preserves the user's visible text; silently enriches coordinates for nearby matching.
const forwardGeocodeAddress = async ({
  sublocality = "",
  area = "",
  city = "",
  state = "",
  country = "India",
} = {}) => {
  const clean = (s) => String(s || "").trim();
  const queryParts = [clean(sublocality), clean(area), clean(city), clean(state)]
    .filter(Boolean)
    .filter((v, i, arr) => arr.findIndex((x) => x.toLowerCase() === v.toLowerCase()) === i);

  if (queryParts.length === 0) return null;
  const fullQuery = queryParts.join(", ");

  let pincode = "";
  let mapplsSubDistrict = "";
  let mapplsLocality = "";
  let mapplsVillage = "";
  let mapplsCity = clean(city);
  let mapplsState = clean(state);

  // 1. Ask Mappls Geocode first (best understanding of Indian chaurahas/villages/pincodes)
  if (isMapplsConfigured()) {
    try {
      const headers = {};
      let url = `https://search.mappls.com/search/address/geocode?address=${encodeURIComponent(fullQuery)}`;
      if (hasRestKey()) {
        url += `&access_token=${encodeURIComponent(process.env.MAPPLS_REST_API_KEY)}`;
      } else {
        const token = await getAccessToken();
        headers.Authorization = `Bearer ${token}`;
      }

      const res = await fetch(url, { headers });
      if (res.ok) {
        const data = await res.json();
        const cop = data?.copResults;
        if (cop) {
          pincode = clean(cop.pincode);
          mapplsSubDistrict = clean(cop.subDistrict);
          mapplsLocality = clean(cop.locality || cop.subLocality);
          mapplsVillage = clean(cop.village);
          mapplsCity = cleanCityName(cop.city || cop.district || mapplsCity);
          mapplsState = clean(cop.state) || mapplsState;

          const mLat = Number(cop.latitude ?? cop.lat);
          const mLon = Number(cop.longitude ?? cop.lng);
          if (Number.isFinite(mLat) && Number.isFinite(mLon) && mLat !== 0 && mLon !== 0) {
            return {
              provider: "mappls",
              latitude: mLat,
              longitude: mLon,
              pincode,
              city: mapplsCity,
              state: mapplsState,
            };
          }
        }
      }
    } catch (err) {
      console.warn("Mappls forward geocode failed, falling back for coordinates:", err.message);
    }
  }

  // 2. Resolve coordinates from the Mappls-enriched address via Nominatim (India only)
  const candidates = [
    fullQuery,
    [mapplsLocality || mapplsVillage, mapplsCity, mapplsState].filter(Boolean).join(", "),
    pincode ? `${pincode}, ${country || "India"}` : "",
    [mapplsSubDistrict, mapplsState].filter(Boolean).join(", "),
    [mapplsCity || clean(city), mapplsState || clean(state), country || "India"]
      .filter(Boolean)
      .join(", "),
  ].filter((q, i, arr) => q && arr.indexOf(q) === i);

  for (const q of candidates) {
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=in&q=${encodeURIComponent(q)}`,
        { headers: { "User-Agent": "Seekshak.com/2.0" } }
      );
      if (!res.ok) continue;
      const items = await res.json();
      const first = items?.[0];
      const lat = Number(first?.lat);
      const lon = Number(first?.lon);
      if (Number.isFinite(lat) && Number.isFinite(lon)) {
        return {
          provider: isMapplsConfigured() ? "mappls+nominatim" : "nominatim",
          latitude: lat,
          longitude: lon,
          pincode,
          city: mapplsCity,
          state: mapplsState,
        };
      }
    } catch {
      // try next candidate
    }
  }

  return null;
};

module.exports = {
  isMapplsConfigured,
  reverseGeocode,
  forwardGeocodeAddress,
  searchPlaces,
  resolveEloc,
};
