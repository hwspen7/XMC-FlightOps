#include "xmc/protocol.hpp"
#ifdef NDEBUG
#undef NDEBUG
#endif
#include <cassert>
#include <cmath>
#include <iostream>
int main() {
    constexpr auto token = "A_ValidPrivateToken123";
    using namespace xmc;
    assert(valid_token(token));
    assert(!valid_token("short"));
    assert(!valid_token("REPLACE_WITH_RANDOM_SECRET_32_CHARACTERS"));
    assert(!parse_command("XMC1|wrong|ARM", token));
    assert(parse_command("XMC1|A_ValidPrivateToken123|ARM", token)->operation == Operation::Arm);
    assert(parse_command("XMC1|A_ValidPrivateToken123|DISARM", token)->operation == Operation::Disarm);
    assert(parse_command("XMC1|A_ValidPrivateToken123|SUSPEND", token)->operation == Operation::Suspend);
    assert(parse_command("XMC1|A_ValidPrivateToken123|RESUME", token)->operation == Operation::Resume);
    assert(!parse_command("XMC1|A_ValidPrivateToken123|RESUME|extra", token));
    const auto cmd = parse_command("XMC1|A_ValidPrivateToken123|CTRL|42|-0.3|0.6", token);
    assert(cmd && cmd->operation == Operation::Control && cmd->sequence == 42);
    assert(std::fabs(cmd->roll + 0.3f) < 0.001f);
    assert(!parse_command("XMC1|A_ValidPrivateToken123|CTRL|5|1.9|0", token));
    assert(!parse_command("XMC1|A_ValidPrivateToken123|CTRL|-5|0|0", token));
    assert(!parse_command("XMC1|A_ValidPrivateToken123|CTRL|4|nan|0", token));
    assert(!parse_command("XMC1|A_ValidPrivateToken123|ACTION|invalid", token));
    assert(parse_command("XMC1|A_ValidPrivateToken123|ACTION|trim-up", token));
    assert(parse_command("XMC1|A_ValidPrivateToken123|ACTION|view-left", token));
    assert(parse_command("XMC1|A_ValidPrivateToken123|ACTION|view-center", token));
    assert(!parse_command("XMC1|A_ValidPrivateToken123|ACTION|sim/operation/quit", token));
    assert(parse_command("XMC1|A_ValidPrivateToken123|THROTTLE|0.75", token));
    assert(!parse_command("XMC1|A_ValidPrivateToken123|THROTTLE|1.2", token));
    assert(parse_command("XMC1|A_ValidPrivateToken123|RUDDER|-0.5", token)->operation == Operation::Rudder);
    assert(parse_command("XMC1|A_ValidPrivateToken123|BRAKES|1", token)->operation == Operation::Brakes);
    assert(parse_command("XMC1|A_ValidPrivateToken123|REVERSE|0.45", token)->operation == Operation::Reverse);
    assert(!parse_command("XMC1|A_ValidPrivateToken123|RUDDER|1.01", token));
    assert(!parse_command("XMC1|A_ValidPrivateToken123|BRAKES|-0.1", token));
    assert(!parse_command("XMC1|A_ValidPrivateToken123|REVERSE|nan", token));
    const std::string fly="XMC1|A_ValidPrivateToken123|FLY|100|100|0|10|90|0|0|0|0|0|0.4|1|0.875|1|15";
    assert(parse_command(fly+"|REV|0.5",token)->live.pilot.reverse==.5);
    assert(parse_command(fly,token)->live.pilot.reverse==0);
    assert(parse_command(fly+"|REV|0.5|RAT|1",token)->live.pilot.reverse_attempt==1);
    assert(parse_command(fly+"|RAT|2",token)->live.pilot.reverse_attempt==2);assert(parse_command(fly+"|RAT|4",token)->live.pilot.reverse_attempt==4);assert(!parse_command(fly+"|RAT|5",token));assert(!parse_command(fly+"|RAT|-1",token));
    assert(!parse_command("XMC1|A_ValidPrivateToken123|ARM|RAT|1",token));
    assert(!parse_command(fly+"|REV|1.1",token));
    assert(!parse_command(fly+"|REV|nan",token));
    assert(!parse_command("XMC1|A_ValidPrivateToken123|ARM|REV|0.5",token));
    assert(parse_command("XMC1|A_ValidPrivateToken123|LRELEASE|100",token)->operation==Operation::LiveRelease);
    assert(!parse_command("XMC1|A_ValidPrivateToken123|LRELEASE|0",token));
    assert(!parse_command("XMC1|A_ValidPrivateToken123|LRELEASE|100|extra",token));
    auto ops=fly;ops.replace(ops.find("|FLY|"),5,"|OPS|");
    ops+="|3|0|30|110|2000|0|200|2000|0|0|0|0|RAT|2|RFM|";
    const auto replacement=parse_command(ops+"2",token);
    assert(replacement && replacement->live.ops.replan==2);
    for(auto bad:{"0","1","3","5","-1","2|RFM|2"})assert(!parse_command(ops+bad,token));
    assert(!parse_command(fly+"|RAT|2|RFM|2",token));
    std::cout << "Protocol tests passed\n";
}
