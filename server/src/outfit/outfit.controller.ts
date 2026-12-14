import { Controller, Get, Query } from '@nestjs/common';
import { OutfitService } from './outfit.service';

@Controller('outfit')
export class OutfitController {
  constructor(private readonly outfitService: OutfitService) {}

  @Get('compose')
  compose(
    @Query('topId') topId: string,
    @Query('bottomId') bottomId: string,
    @Query('gender') gender: string = 'male',
  ) {
    return this.outfitService.compose(Number(topId), Number(bottomId), gender);
  }
}
