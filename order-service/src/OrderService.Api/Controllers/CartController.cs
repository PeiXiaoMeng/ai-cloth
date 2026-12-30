using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using OrderService.Application.Services;

namespace OrderService.Api.Controllers;

[ApiController]
[Route("cart")]
[Authorize]
public class CartController : ControllerBase
{
    private readonly CartService _cart;

    public CartController(CartService cart) => _cart = cart;

    private int UserId => int.Parse(User.FindFirst("sub")?.Value
        ?? throw new UnauthorizedAccessException("Missing sub claim"));

    [HttpGet]
    public async Task<IActionResult> Get(CancellationToken ct) =>
        Ok(await _cart.GetAsync(UserId, ct));

    public record AddItemRequest(int ItemId, int Quantity);

    [HttpPost("items")]
    public async Task<IActionResult> AddItem([FromBody] AddItemRequest req, CancellationToken ct)
    {
        try
        {
            return Ok(await _cart.AddItemAsync(UserId, req.ItemId, req.Quantity, ct));
        }
        catch (KeyNotFoundException ex) { return NotFound(new { message = ex.Message }); }
    }

    public record UpdateQtyRequest(int Quantity);

    [HttpPatch("items/{itemId:int}")]
    public async Task<IActionResult> UpdateQuantity(int itemId, [FromBody] UpdateQtyRequest req, CancellationToken ct)
    {
        try
        {
            return Ok(await _cart.UpdateQuantityAsync(UserId, itemId, req.Quantity, ct));
        }
        catch (KeyNotFoundException ex) { return NotFound(new { message = ex.Message }); }
    }

    [HttpDelete("items/{itemId:int}")]
    public async Task<IActionResult> RemoveItem(int itemId, CancellationToken ct) =>
        Ok(await _cart.RemoveItemAsync(UserId, itemId, ct));
}
