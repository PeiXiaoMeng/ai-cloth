using System.Text;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using OrderService.Application.Abstractions;
using OrderService.Application.Services;
using OrderService.Infrastructure.Clients;
using OrderService.Infrastructure.Data;

var builder = WebApplication.CreateBuilder(args);

// ---- Database (SQLite for local dev; swap provider/connection string for PostgreSQL / SQL Server) ----
var connectionString = builder.Configuration.GetConnectionString("OrderDb") ?? "Data Source=order.db";
builder.Services.AddDbContext<OrderDbContext>(options => options.UseSqlite(connectionString));
builder.Services.AddScoped<IOrderDbContext>(sp => sp.GetRequiredService<OrderDbContext>());

// ---- Shared JWT with the NestJS service (HS256, secret = JWT_SECRET) ----
var jwtSecret = builder.Configuration["Jwt:Secret"] ?? "change-me-to-a-random-string";
// HS256 requires >= 256 bits (32 bytes) in .NET's IdentityModel. HMAC-SHA256
// zero-pads keys shorter than its 64-byte block, so right-padding a shorter
// shared secret with 0x00 produces the exact same signature NestJS's
// jsonwebtoken creates from the raw secret. No change to the NestJS server needed.
var secretBytes = Encoding.UTF8.GetBytes(jwtSecret);
if (secretBytes.Length < 16)
    throw new InvalidOperationException("Jwt:Secret must be at least 16 bytes, matching the NestJS JWT_SECRET");
if (secretBytes.Length < 32)
{
    var padded = new byte[32];
    secretBytes.CopyTo(padded, 0);
    secretBytes = padded;
}
var signingKey = new SymmetricSecurityKey(secretBytes);
builder.Services
    .AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(options =>
    {
        // Keep "sub" as-is so User.FindFirst("sub") matches NestJS's JWT payload
        options.MapInboundClaims = false;
        options.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = false,
            ValidateAudience = false,
            ValidateIssuerSigningKey = true,
            IssuerSigningKey = signingKey,
            ValidateLifetime = true,
            ClockSkew = TimeSpan.FromSeconds(30),
        };
    });
builder.Services.AddAuthorization();

// ---- Catalog client (NestJS) ----
var nestBaseUrl = builder.Configuration["Services:NestBaseUrl"] ?? "http://localhost:3000";
builder.Services.AddHttpClient<ICatalogClient, NestCatalogClient>(client =>
{
    client.BaseAddress = new Uri(nestBaseUrl);
    client.Timeout = TimeSpan.FromSeconds(10);
});

// ---- Application services ----
builder.Services.AddScoped<CartService>();
builder.Services.AddScoped<OrderAppService>();

builder.Services.AddControllers();
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen();

var app = builder.Build();

// Create schema on startup for local dev (replace with EF Core migrations in production)
using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<OrderDbContext>();
    db.Database.EnsureCreated();
}

// ---- Built-in read-only DB viewer (http://localhost:<port>/db) ----
var dbViewerEnabled = app.Environment.IsDevelopment() || builder.Configuration.GetValue<bool>("DbViewer:Enabled");
if (dbViewerEnabled)
{
    app.UseStaticFiles();
    app.MapGet("/db", () => Results.Redirect("/db/index.html"));
    app.Lifetime.ApplicationStarted.Register(() =>
    {
        var url = app.Urls.FirstOrDefault() ?? "http://localhost:5000";
        app.Logger.LogInformation("DB Viewer: {Url}/db", url.TrimEnd('/'));
        if (builder.Configuration.GetValue<bool>("DbViewer:OpenBrowser"))
        {
            try
            {
                System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo($"{url.TrimEnd('/')}/db")
                { UseShellExecute = true });
            }
            catch (Exception ex)
            {
                app.Logger.LogWarning(ex, "Could not open the DB Viewer in a browser");
            }
        }
    });
}

if (app.Environment.IsDevelopment())
{
    app.UseSwagger();
    app.UseSwaggerUI();
}

app.UseAuthentication();
app.UseAuthorization();
app.MapControllers();
app.MapGet("/health", () => Results.Ok(new { status = "ok" }));

app.Run();
