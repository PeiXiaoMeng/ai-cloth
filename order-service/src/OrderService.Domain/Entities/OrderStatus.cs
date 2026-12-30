namespace OrderService.Domain.Entities;

/// <summary>
/// Order lifecycle states.
/// CREATED -> PAID -> SHIPPED -> COMPLETED
/// CREATED -> CANCELLED (user cancel / timeout)
/// PAID -> REFUNDED (refund)
/// </summary>
public enum OrderStatus
{
    Created = 0,
    Paid = 1,
    Shipped = 2,
    Completed = 3,
    Cancelled = 4,
    Refunded = 5,
}
