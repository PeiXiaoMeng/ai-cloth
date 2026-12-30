namespace OrderService.Application.Abstractions;

public record CatalogItem(int Id, string Title, string Image, string Category, decimal Price);

/// <summary>
/// Fetches authoritative item details from the existing NestJS catalog service
/// so cart/order snapshots match real products.
/// </summary>
public interface ICatalogClient
{
    Task<CatalogItem?> GetItemAsync(int itemId, CancellationToken ct = default);
}
