using Microsoft.EntityFrameworkCore;
using OrderService.Application.Abstractions;
using OrderService.Domain.Entities;

namespace OrderService.Application.Services;

public record CartDto(int ItemId, string Title, string Image, decimal UnitPrice, int Quantity, decimal Subtotal);
public record CartView(int UserId, List<CartDto> Items, decimal TotalAmount);

public class CartService
{
    private readonly IOrderDbContext _db;
    private readonly ICatalogClient _catalog;

    public CartService(IOrderDbContext db, ICatalogClient catalog)
    {
        _db = db;
        _catalog = catalog;
    }

    public async Task<CartView> GetAsync(int userId, CancellationToken ct = default)
    {
        var cart = await GetOrCreateCartAsync(userId, ct);
        return ToView(cart);
    }

    public async Task<CartView> AddItemAsync(int userId, int itemId, int quantity, CancellationToken ct = default)
    {
        if (quantity <= 0) throw new ArgumentOutOfRangeException(nameof(quantity));
        var item = await _catalog.GetItemAsync(itemId, ct)
            ?? throw new KeyNotFoundException($"Item {itemId} not found in catalog");

        var cart = await GetOrCreateCartAsync(userId, ct);
        var currentQty = cart.Items.FirstOrDefault(i => i.ItemId == itemId)?.Quantity ?? 0;
        cart.UpsertItem(itemId, currentQty + quantity, item.Title, item.Image, item.Price);
        await _db.SaveChangesAsync(ct);
        return ToView(cart);
    }

    public async Task<CartView> UpdateQuantityAsync(int userId, int itemId, int quantity, CancellationToken ct = default)
    {
        var cart = await GetOrCreateCartAsync(userId, ct);
        if (quantity <= 0)
        {
            cart.RemoveItem(itemId);
        }
        else
        {
            var item = await _catalog.GetItemAsync(itemId, ct)
                ?? throw new KeyNotFoundException($"Item {itemId} not found in catalog");
            cart.UpsertItem(itemId, quantity, item.Title, item.Image, item.Price);
        }
        await _db.SaveChangesAsync(ct);
        return ToView(cart);
    }

    public async Task<CartView> RemoveItemAsync(int userId, int itemId, CancellationToken ct = default)
    {
        var cart = await GetOrCreateCartAsync(userId, ct);
        cart.RemoveItem(itemId);
        await _db.SaveChangesAsync(ct);
        return ToView(cart);
    }

    private async Task<Cart> GetOrCreateCartAsync(int userId, CancellationToken ct)
    {
        var cart = await _db.Carts
            .Include(c => c.Items)
            .FirstOrDefaultAsync(c => c.UserId == userId, ct);
        if (cart is not null) return cart;

        cart = new Cart { UserId = userId };
        _db.Carts.Add(cart);
        await _db.SaveChangesAsync(ct); // get generated cart.Id before adding items
        return cart;
    }

    private static CartView ToView(Cart cart)
    {
        var items = cart.Items
            .OrderBy(i => i.Id)
            .Select(i => new CartDto(i.ItemId, i.TitleSnapshot, i.ImageSnapshot,
                i.UnitPrice, i.Quantity, i.UnitPrice * i.Quantity))
            .ToList();
        return new CartView(cart.UserId, items, items.Sum(i => i.Subtotal));
    }
}
