using System.Text.Json;
using Microsoft.Extensions.Logging;
using OrderService.Application.Abstractions;

namespace OrderService.Infrastructure.Clients;

/// <summary>
/// Calls the existing NestJS catalog (GET /items/{id}) to resolve authoritative
/// item details for cart/order snapshots.
/// </summary>
public class NestCatalogClient : ICatalogClient
{
    private readonly HttpClient _http;
    private readonly ILogger<NestCatalogClient> _logger;

    public NestCatalogClient(HttpClient http, ILogger<NestCatalogClient> logger)
    {
        _http = http;
        _logger = logger;
    }

    public async Task<CatalogItem?> GetItemAsync(int itemId, CancellationToken ct = default)
    {
        try
        {
            var res = await _http.GetAsync($"/items/{itemId}", ct);
            if (!res.IsSuccessStatusCode) return null;

            using var doc = await JsonDocument.ParseAsync(
                await res.Content.ReadAsStreamAsync(ct), cancellationToken: ct);
            var root = doc.RootElement;
            var id = root.TryGetProperty("id", out var idEl) ? idEl.GetInt32() : itemId;
            var title = root.TryGetProperty("title", out var titleEl) ? titleEl.GetString() ?? "" : "";
            var image = root.TryGetProperty("image", out var imageEl) ? imageEl.GetString() ?? "" : "";
            var category = root.TryGetProperty("category", out var catEl) ? catEl.GetString() ?? "" : "";
            // The current catalog has no price column; price is planned for the catalog in a later step.
            decimal price = root.TryGetProperty("price", out var priceEl) && priceEl.TryGetDecimal(out var p) ? p : 0m;
            return new CatalogItem(id, title, image, category, price);
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Failed to resolve catalog item {ItemId}", itemId);
            return null;
        }
    }
}
