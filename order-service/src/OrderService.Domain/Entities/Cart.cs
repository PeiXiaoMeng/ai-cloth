namespace OrderService.Domain.Entities;

/// <summary>A user's shopping cart. One cart per user.</summary>
public class Cart
{
    public int Id { get; set; }
    public int UserId { get; set; }
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;

    public List<CartItem> Items { get; set; } = new();

    public void UpsertItem(int itemId, int quantity, string title, string image, decimal price)
    {
        if (quantity <= 0) throw new ArgumentOutOfRangeException(nameof(quantity));

        var existing = Items.FirstOrDefault(i => i.ItemId == itemId);
        if (existing is null)
        {
            Items.Add(new CartItem
            {
                ItemId = itemId,
                Quantity = quantity,
                TitleSnapshot = title,
                ImageSnapshot = image,
                UnitPrice = price,
            });
        }
        else
        {
            existing.Quantity = quantity;
            existing.TitleSnapshot = title;
            existing.ImageSnapshot = image;
            existing.UnitPrice = price;
        }
        UpdatedAt = DateTime.UtcNow;
    }

    public bool RemoveItem(int itemId)
    {
        var item = Items.FirstOrDefault(i => i.ItemId == itemId);
        if (item is null) return false;
        Items.Remove(item);
        UpdatedAt = DateTime.UtcNow;
        return true;
    }
}

public class CartItem
{
    public int Id { get; set; }
    public int CartId { get; set; }
    public Cart Cart { get; set; } = null!;
    public int ItemId { get; set; }
    public int Quantity { get; set; }
    public string TitleSnapshot { get; set; } = string.Empty;
    public string ImageSnapshot { get; set; } = string.Empty;
    public decimal UnitPrice { get; set; }
}
