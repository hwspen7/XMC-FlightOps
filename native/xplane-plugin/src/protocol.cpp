#include "xmc/protocol.hpp"
#include <charconv>
#include <sstream>
#include <locale>
#include <cmath>
#include <cerrno>
#include <cstdlib>
#include <string>
#include <array>

namespace xmc {
namespace {
bool token_equals(std::string_view a, std::string_view b) {
    if (a.size() != b.size()) return false;
    unsigned char mismatch = 0;
    for (std::size_t i = 0; i < a.size(); ++i)
        mismatch |= static_cast<unsigned char>(a[i] ^ b[i]);
    return mismatch == 0;
}
bool parse_float(std::string_view text, float& output) {
    if (text.empty() || text.size() > 32) return false;
    const std::string value(text);
    char* end = nullptr;
    errno = 0;
    const float parsed = std::strtof(value.c_str(), &end);
    if (errno != 0 || end != value.c_str() + value.size() || !std::isfinite(parsed)) return false;
    output = parsed;
    return true;
}
bool parse_sequence(std::string_view text, std::uint64_t& result) {
    if (text.empty() || text.front() == '-') return false;
    const auto [ptr, error] = std::from_chars(text.data(), text.data() + text.size(), result);
    return error == std::errc{} && ptr == text.data() + text.size();
}
}  // namespace
bool valid_token(std::string_view token) {
    if (token.size() < 16 || token.size() > 128 || token.starts_with("REPLACE_WITH")) return false;
    for (char c : token) {
        if (!(c >= 'a' && c <= 'z') && !(c >= 'A' && c <= 'Z') &&
            !(c >= '0' && c <= '9') && c != '_' && c != '-') return false;
    }
    return true;
}
std::optional<Command> parse_command(std::string_view packet, std::string_view token) {
    if (packet.size() > 768 || !valid_token(token)) return std::nullopt;
    std::array<std::string_view, 54> parts{};
    std::size_t count = 0, offset = 0;
    while (offset <= packet.size() && count < parts.size()) {
        const auto end = packet.find('|', offset);
        parts[count++] = packet.substr(offset, end == std::string_view::npos ? end : end - offset);
        if (end == std::string_view::npos) break;
        offset = end + 1;
    }
    if (count < 3 || parts[0] != "XMC1" || !token_equals(parts[1], token)) return std::nullopt;
    if (count==parts.size()) return std::nullopt;
    std::uint64_t allowed{},mask{};
    FailureMap slots=default_failures;
    if(count>=6 && (parts[count-3]=="INC" || parts[count-3].starts_with("INC:"))){
        if(!parse_sequence(parts[count-2],allowed) || !allowed ||
           !parse_sequence(parts[count-1],mask) || (mask & ~allowed)) return std::nullopt;
        if(parts[count-3]=="INC"){
            if(allowed>63)return std::nullopt;
        }else{
            auto ids=parts[count-3].substr(4);
            if(!ids.starts_with(failure_digest) || ids.size()<=failure_digest.size() ||
                ids[failure_digest.size()]!=':')return std::nullopt;
            ids.remove_prefix(failure_digest.size()+1);
            unsigned used=0;
            for(;;){
                const auto end=ids.find(',');
                std::uint64_t id{};
                if(used>=slots.size() || !parse_sequence(ids.substr(0,end),id) ||
                   id>=failure_catalog.size() || (used && id<=slots[used-1]))return std::nullopt;
                slots[used++]=unsigned(id);
                if(end==std::string_view::npos)break;
                ids.remove_prefix(end+1);
            }
            if(allowed!=((1u<<used)-1))return std::nullopt;
        }
        count-=3;
    }
    std::uint64_t replan=0;
    if(count>=5 && parts[count-2]=="RFM"){
        if(!parse_sequence(parts[count-1],replan)||!replan||replan>4)return std::nullopt;
        count-=2;
    }
    std::uint64_t reverse_attempt=0;bool attempt_field=false;
    if(count>=5&&parts[count-2]=="RAT"){
        attempt_field=true;
        if(!parse_sequence(parts[count-1],reverse_attempt)||reverse_attempt>4)return std::nullopt;
        count-=2;
    }
    float reverse=0;bool reverse_field=false;
    if(count>=5&&parts[count-2]=="REV"){
        reverse_field=true;
        if(!parse_float(parts[count-1],reverse)||reverse<0||reverse>1)return std::nullopt;
        count-=2;
    }
    const bool pose=(count==16 || count==28 || count==27 || count==39) && parts[2]=="PATH";
    const bool env=(count==34 || count==46) && parts[2]=="ENV";
    const bool mcp=env || ((count==32 || count==44) && parts[2]=="MCP");
    const bool ops=mcp || ((count==30 || count==42) && parts[2]=="OPS");
    const bool physics=ops || ((count==18 || count==30) && parts[2]=="FLY");
    if(replan&&(!ops||allowed||replan!=reverse_attempt||reverse!=0))return std::nullopt;
    if ((allowed || reverse_field || attempt_field) && !physics) return std::nullopt;
    if (physics || pose || (count == 11 && parts[2] == "LIVE") || (count == 4 && (parts[2] == "LSTOP" || parts[2] == "LRELEASE"))) {
        Command cmd{count == 4 ? (parts[2]=="LRELEASE"?Operation::LiveRelease:Operation::LiveStop) : Operation::Live};
        auto& f = cmd.live;
        if (!parse_sequence(parts[3], f.session) || !f.session || f.session > 9999999999999ULL) return std::nullopt;
        if (count == 4) return cmd;
        if (!parse_sequence(parts[4], f.issued) || f.issued < f.session || f.issued > 9999999999999ULL)
            return std::nullopt;
        const auto read = [&](int i, double& value, double min, double max) {
            const auto part = parts[i];
            if (part.empty() || part.size() > 32) return false;
            std::istringstream input{std::string(part)};
            input.imbue(std::locale::classic());
            input >> std::noskipws >> value;
            return input && input.eof() && std::isfinite(value) && value >= min && value <= max;
        };
        if (physics) {
            f.slots=slots;f.incident_allowed=unsigned(allowed);f.incident_mask=unsigned(mask);
            auto& p=f.pilot;
            if (!read(5,f.lat,-85,85) || !read(6,f.lon,-180,180) || !read(7,f.track,0,360)
                || (parts[8]!="0" && parts[8]!="1")
                || !read(9,p.roll,-1,1) || !read(10,p.pitch,-1,1) || !read(11,p.yaw,-1,1)
                || !read(12,p.throttle,0,1) || !read(13,p.brakes,0,1) || !read(14,p.gear,0,1)
                || std::floor(p.gear)!=p.gear || !read(15,p.flap,0,1) || !read(16,p.spoiler,0,1)
                || !read(17,p.lights,0,31) || std::floor(p.lights)!=p.lights) return std::nullopt;
            if (ops) {
                auto& o=f.ops;
                auto integer=[&](int i,int lo,int hi,int& out){
                    double value{};
                    if (!read(i,value,lo,hi) || std::floor(value)!=value) return false;
                    out=int(value);return true;
                };
                int ap{},ground{},park{};
                if(!integer(18,0,96,o.count) || !integer(19,0,95,o.index)
                   || (o.count && (o.count<2 || o.index>=o.count))
                   || !read(20,o.lat,-85,85) || !read(21,o.lon,-180,180)
                   || !integer(22,-2000,51000,o.altitude) || !integer(23,0,1,ap)
                   || !read(24,o.knots,0,350) || !integer(25,-2000,51000,o.selected)
                   || !read(26,o.tow,-60000,60000) || !read(27,o.moment,-450000,450000)
                   || !integer(28,0,1,park) || !integer(29,0,1,ground)
                   || (ap && (allowed || !o.count || o.knots<120 || park || o.moment || o.tow))
                   || ((park || o.tow || o.moment) && (!ground || p.throttle!=0))) return std::nullopt;
                o.enabled=true;o.engage=ap;o.ground=ground;o.park=park;o.mcp=mcp;
                if(mcp && (!read(30,o.heading_true,0,360) || !read(31,o.vertical_fpm,-6000,6000))) return std::nullopt;
                if(env && (!integer(32,0,365,f.utc_day) || !integer(33,0,86399,f.utc_seconds))) return std::nullopt;
                f.historical_clock=env;
            }
            f.physics=true;
            f.initialize=parts[8]=="1";
            p.reverse=reverse;p.reverse_attempt=unsigned(reverse_attempt);
            if(replan){
                if(f.initialize||f.ops.count<2||f.ops.engage||f.ops.ground||f.ops.park||f.ops.moment||f.ops.tow)return std::nullopt;
                f.ops.replan=unsigned(replan);
            }
            if(f.initialize&&reverse_attempt)return std::nullopt;
            if(reverse>0&&(f.initialize||p.throttle!=0||!p.gear||f.ops.engage||f.ops.park||f.ops.tow||f.ops.moment))return std::nullopt;
        } else if (!read(5,f.lat,-85,85) || !read(6,f.lon,-180,180) || !read(7,f.msl,pose?-500:0,15500) ||
            !read(8,f.speed,pose?0:40,390) || !read(9,f.climb,-61,61) || !read(10,f.track,0,360)) return std::nullopt;
        f.pose=pose;
        if (pose && (!read(11,f.heading,0,360) || !read(12,f.pitch,-20,25) || !read(13,f.bank,-60,60)
            || !read(14,f.rate,0,4) || !read(15,f.terrain,0,1))) return std::nullopt;
        f.weather=ops ? (env ? count==46 : mcp ? count==44 : count==42) : count==28 || count==39 || count==30;
        f.cockpit=count==27 || count==39;
        if (f.cockpit) {
            const int i=f.weather?28:16;
            auto& s=f.systems;
            if (!read(i,s.gear,0,1) || !read(i+1,s.flap,0,1) || !read(i+2,s.brake,0,1)
                || !read(i+3,s.spoiler,0,1) || !read(i+4,s.lights,0,31) || std::floor(s.lights)!=s.lights
                || !read(i+5,s.throttle,0,1) || !read(i+6,s.n1,0,110) || !read(i+7,s.n2,0,110)
                || !read(i+8,s.thrust,0,150) || !read(i+9,s.flow,0,4) || !read(i+10,s.ias,0,760))
                return std::nullopt;
        }
        if (f.weather) {
            const int k=env?34:mcp?32:ops?30:physics?18:16;
            if (!read(k,f.qnh,800,1100) || !read(k+1,f.sea_c,-90,65) || !read(k+2,f.cloud,0,1)
                || !read(k+3,f.rain,0,1)) return std::nullopt;
            for (int j=0;j<4;j++)
                if (!read(k+4+2*j,f.wind[j],0,180) || !read(k+5+2*j,f.direction[j],0,360)) return std::nullopt;
        }
        return cmd;
    }
    if (count == 3 && parts[2] == "ARM") return Command{Operation::Arm, 0, 0, 0, 0, {}};
    if (count == 3 && parts[2] == "DISARM") return Command{Operation::Disarm, 0, 0, 0, 0, {}};
    if (count == 3 && parts[2] == "SUSPEND") return Command{Operation::Suspend, 0, 0, 0, 0, {}};
    if (count == 3 && parts[2] == "RESUME") return Command{Operation::Resume, 0, 0, 0, 0, {}};
    if (count == 6 && parts[2] == "CTRL") {
        Command cmd{Operation::Control, 0, 0, 0, 0, {}};
        if (!parse_sequence(parts[3], cmd.sequence) ||
            !parse_float(parts[4], cmd.roll) || !parse_float(parts[5], cmd.pitch) ||
            std::fabs(cmd.roll) > 1 || std::fabs(cmd.pitch) > 1) return std::nullopt;
        return cmd;
    }
    if (count == 4 && (parts[2] == "RUDDER" || parts[2] == "BRAKES" || parts[2] == "REVERSE")) {
        Command cmd{parts[2] == "RUDDER" ? Operation::Rudder : parts[2] == "BRAKES" ? Operation::Brakes : Operation::Reverse};
        if (!parse_float(parts[3], cmd.throttle) ||
            (parts[2] == "RUDDER" ? std::fabs(cmd.throttle) > 1 : cmd.throttle < 0 || cmd.throttle > 1)) return std::nullopt;
        return cmd;
    }
    if (count == 4 && parts[2] == "THROTTLE") {
        Command cmd{Operation::Throttle, 0, 0, 0, 0, {}};
        if (!parse_float(parts[3], cmd.throttle) || cmd.throttle < 0 || cmd.throttle > 1) return std::nullopt;
        return cmd;
    }
    if (count == 4 && parts[2] == "ACTION") {
        constexpr std::array<std::string_view, 13> allowed{
            "trim-up", "trim-down", "flaps-up", "flaps-down", "gear-toggle", "spoilers-toggle",
            "view-left", "view-right", "view-up", "view-down", "view-center", "view-zoom-in", "view-zoom-out"};
        for (auto name : allowed) if (parts[3] == name) return Command{Operation::Action, 0, 0, 0, 0, parts[3]};
    }
    return std::nullopt;
}
}  // namespace xmc
