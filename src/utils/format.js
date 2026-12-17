const MONTHS_ID = [
  "Jan", "Feb", "Mar", "Apr", "Mei", "Jun",
  "Jul", "Agt", "Sep", "Okt", "Nov", "Des",
];

const getWibParts = (dateObj) => {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(dateObj);

  const map = {};
  for (const part of parts) {
    map[part.type] = part.value;
  }

  const day = parseInt(map.day, 10);
  const monthName = MONTHS_ID[parseInt(map.month, 10) - 1];
  const year = map.year;
  const hour = map.hour === "24" ? "00" : map.hour;

  return {
    dateStr: `${day} ${monthName} ${year}`,
    timeShort: `${hour}:${map.minute}`,
    timeFull: `${hour}:${map.minute}:${map.second}`,
  };
};

const extractRawDate = (value) => {
  if (!value) return null;
  if (typeof value === "object" && !(value instanceof Date)) {
    return (
      value.dibayar_pada ||
      value.tanggal_pesanan ||
      value.tanggal ||
      value.tgl_pesanan ||
      value.created_at ||
      null
    );
  }
  return value;
};

export const rupiah = (value = 0) =>
  new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(Number(value) || 0);

export const tanggal = (value, withTime = false) => {
  const rawDate = extractRawDate(value);
  if (!rawDate) return "—";

  try {
    if (typeof rawDate === "string") {
      const trimmed = rawDate.trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
        const [year, month, day] = trimmed.split("-");
        const formattedDate = `${parseInt(day, 10)} ${MONTHS_ID[parseInt(month, 10) - 1]} ${year}`;
        return withTime ? `${formattedDate}, 00:00 WIB` : formattedDate;
      }
    }

    const parsedDate = rawDate instanceof Date ? rawDate : new Date(rawDate);
    if (Number.isNaN(parsedDate.getTime())) return String(rawDate);

    const { dateStr, timeShort } = getWibParts(parsedDate);
    return withTime ? `${dateStr}, ${timeShort} WIB` : dateStr;
  } catch {
    return String(rawDate);
  }
};

export const formatWaktuRealtime = (value = new Date()) => {
  const rawDate = extractRawDate(value) || new Date();

  try {
    const parsedDate = rawDate instanceof Date ? rawDate : new Date(rawDate);
    if (Number.isNaN(parsedDate.getTime())) return "—";

    const { dateStr, timeFull } = getWibParts(parsedDate);
    return `${dateStr}, ${timeFull} WIB`;
  } catch {
    return "—";
  }
};