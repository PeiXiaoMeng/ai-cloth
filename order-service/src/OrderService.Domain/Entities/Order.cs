namespace OrderService.Domain.Entities;

/// <summary>
/// An order created from a cart. Line items carry an immutable snapshot of the
/// catalog item (title / price / image) so history is stable when items change.
/// </summary>
public class Order
{
    public int Id { get; set; }
    public string OrderNo { get; set; } = string.Empty;
    public string IdempotencyKey { get; set; } = string.Empty;
    public int UserId { get; set; }
    public OrderStatus Status { get; set; } = OrderStatus.Created;
    public decimal TotalAmount { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime? PaidAt { get; set; }

    public List<OrderItem> Items { get; set; } = new();

    // ---- State machine transitions ----

    public void MarkPaid()
    {
        EnsureStatus(OrderStatus.Created);
        Status = OrderStatus.Paid;
        PaidAt = DateTime.UtcNow;
    }

    public void Cancel()
    {
        EnsureStatus(OrderStatus.Created);
        Status = OrderStatus.Cancelled;
    }

    public void MarkShipped()
    {
        EnsureStatus(OrderStatus.Paid);
        Status = OrderStatus.Shipped;
    }

    public void Complete()
    {
        EnsureStatus(OrderStatus.Shipped);
        Status = OrderStatus.Completed;
    }

    public void Refund()
    {
        if (Status is not (OrderStatus.Paid or OrderStatus.Shipped or OrderStatus.Completed))
            throw new InvalidOperationException($"Cannot refund an order in status {Status}");
        Status = OrderStatus.Refunded;
    }

    private void EnsureStatus(OrderStatus expected)
    {
        if (Status != expected)
            throw new InvalidOperationException($"Expected order status {expected}, actual {Status}");
    }
}

public class OrderItem
{
    public int Id { get; set; }
    public int OrderId { get; set; }
    public Order Order { get; set; } = null!;
    public int ItemId { get; set; }
    public string TitleSnapshot { get; set; } = string.Empty;
    public string ImageSnapshot { get; set; } = string.Empty;
    public decimal UnitPrice { get; set; }
    public int Quantity { get; set; }
}
