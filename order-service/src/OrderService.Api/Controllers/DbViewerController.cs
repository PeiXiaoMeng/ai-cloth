using System.Data;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using OrderService.Infrastructure.Data;

namespace OrderService.Api.Controllers;

/// <summary>
/// Read-only web DB viewer (a lightweight local equivalent of Prisma Studio).
/// Table names are whitelisted against the EF model so no arbitrary SQL can be run.
/// </summary>
[ApiController]
[Route("db/api")]
public class DbViewerController : ControllerBase
{
    private readonly OrderDbContext _db;
    private readonly IWebHostEnvironment _env;
    private readonly IConfiguration _config;

    public DbViewerController(OrderDbContext db, IWebHostEnvironment env, IConfiguration config)
    {
        _db = db;
        _env = env;
        _config = config;
    }

    private bool IsEnabled() =>
        _env.IsDevelopment() || _config.GetValue<bool>("DbViewer:Enabled");

    private List<string> AllowedTables() =>
        _db.Model.GetEntityTypes()
            .Select(e => e.GetTableName())
            .Where(n => !string.IsNullOrEmpty(n))
            .Distinct()
            .OrderBy(n => n)
            .ToList()!;

    [HttpGet("tables")]
    public IActionResult Tables()
    {
        if (!IsEnabled()) return NotFound();
        return Ok(AllowedTables());
    }

    [HttpGet("rows")]
    public IActionResult Rows([FromQuery] string table, [FromQuery] int limit = 200)
    {
        if (!IsEnabled()) return NotFound();

        var allowed = AllowedTables();
        if (string.IsNullOrWhiteSpace(table) || !allowed.Contains(table))
            return BadRequest(new { message = "Unknown table", allowed });

        limit = Math.Clamp(limit, 1, 1000);
        var conn = _db.Database.GetDbConnection();
        var wasOpen = conn.State == ConnectionState.Open;
        if (!wasOpen) conn.Open();
        try
        {
            var columns = new List<string>();
            using (var cmd = conn.CreateCommand())
            {
                cmd.CommandText = $"PRAGMA table_info(\"{table}\")";
                using var reader = cmd.ExecuteReader();
                while (reader.Read())
                    columns.Add(reader.GetString(1)); // PRAGMA column "name"
            }

            var rows = new List<Dictionary<string, string?>>();
            using (var cmd = conn.CreateCommand())
            {
                cmd.CommandText = $"SELECT * FROM \"{table}\" LIMIT {limit}";
                using var reader = cmd.ExecuteReader();
                while (reader.Read())
                {
                    var dict = new Dictionary<string, string?>();
                    for (var i = 0; i < reader.FieldCount; i++)
                        dict[reader.GetName(i)] = reader.IsDBNull(i) ? null : reader.GetValue(i).ToString();
                    rows.Add(dict);
                }
            }
            return Ok(new { table, columns, rows, limit });
        }
        finally
        {
            if (!wasOpen) conn.Close();
        }
    }
}
