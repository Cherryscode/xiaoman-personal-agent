export function weatherLine(weather, now) {
    if (!weather || weather.approved !== true || typeof weather.city !== 'string' || !weather.city.trim() ||
        !Number.isSafeInteger(weather.observed) || weather.observed > now || now - weather.observed > 6 * 3600000 ||
        typeof weather.summary !== 'string' || weather.summary.length > 40)
        return '';
    const temp = Number.isFinite(weather.temperature) && weather.temperature >= -60 && weather.temperature <= 60 ? `，${Math.round(weather.temperature)}℃` : '';
    return `天气 ${weather.city.trim()} ${weather.summary.trim()}${temp}。`;
}
