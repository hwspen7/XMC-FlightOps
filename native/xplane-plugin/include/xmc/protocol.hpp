#pragma once
#include <cstdint>
#include "xmc/failure_catalog.hpp"
#include <optional>
#include <string_view>

namespace xmc {
enum class Operation { Arm, Control, Disarm, Suspend, Resume, Throttle, Rudder, Brakes, Reverse, Action, Live, LiveStop, LiveRelease };
struct LiveFrame {
    FailureMap slots=default_failures;
    unsigned incident_allowed{}, incident_mask{};
    std::uint64_t session = 0, issued = 0;
    double lat = 0, lon = 0, msl = 0, speed = 0, climb = 0, track = 0;
    bool physics=false,initialize=false;
    bool historical_clock=false;
    int utc_day{}, utc_seconds{};
    struct {
        double roll{},pitch{},yaw{},throttle{},brakes{},gear{},flap{},spoiler{},lights{},reverse{};
        unsigned reverse_attempt{};
    } pilot;
    struct Operations {
        bool enabled{}, ground{}, park{}, engage{}, mcp{};
        unsigned replan{};
        int count{}, index{}, altitude{}, selected{};
        double lat{},lon{},knots{},tow{},moment{},heading_true{},vertical_fpm{};
    } ops;
    bool pose=false, weather=false, cockpit=false;
    struct {
        double gear{},flap{},brake{},spoiler{},lights{},throttle{},n1{},n2{},thrust{},flow{},ias{};
    } systems;
    double heading=0,pitch=0,bank=0,rate=1,terrain=0;
    double qnh=0,sea_c=0,cloud=0,rain=0,wind[4]{},direction[4]{};
};
struct Command {
    Operation operation;
    std::uint64_t sequence = 0;
    float roll = 0;
    float pitch = 0;
    float throttle = 0;
    std::string_view action;
    LiveFrame live{};
};
// The caller must independently authenticate the source IP and shared token.
std::optional<Command> parse_command(std::string_view packet, std::string_view token);
bool valid_token(std::string_view token);
}  // namespace xmc
